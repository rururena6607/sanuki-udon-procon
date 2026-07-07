/**
 * 複数チームの試合を管理するメモリ内ストア。
 *
 * 交通量（道路状態）は全チーム共通にするため、ある日 d の全チーム提出が揃った時点で、
 * 各チームへ「自分以外の合計滞在ステップ」を `setExternalStay(d, ...)` で注入する。
 * engine の Match は agg = (自チーム滞在 + 他チーム滞在) / teamCount で道路状態を決めるため、
 * これで全チームの道路状態が一致する（day d+1 以降で参照される）。
 *
 * MatchSession は HTTP サーバー(app.ts)と自己対戦(replay.ts)の双方から使われ、
 * 日進行のゲート・集計・リプレイ生成ロジックを一元化する。
 */
import { Match, rankTeams, sumStay } from '@udon/engine';
import type {
  AgentAssignment,
  AgentConfig,
  DayResult,
  DaySubmission,
  MatchConfig,
  RoadState,
  TeamScore,
} from '@udon/engine';
import type { DayStartInfo } from '@udon/engine';
import { defaultAssignments } from './bot.js';

export interface TeamSpec {
  teamId: string;
  token: string;
}

/** CONTRACT §4 の MatchReplay 形式。 */
export interface MatchReplay {
  config: MatchConfig;
  teams: string[];
  assignments: Record<string, AgentAssignment[]>;
  days: Array<{
    day: number;
    roadStates: Record<string, RoadState>;
    results: Record<string, DayResult>;
    inventoryStart: Record<string, Record<number, number>>;
  }>;
  scores: TeamScore[];
  ranking: Array<{ rank: number; teamId: string }>;
}

/** フォーマット不正・過大提出を表すエラー（HTTP 400 / valid:false に対応）。 */
export class SubmissionError extends Error {}
/** 認証・状態遷移エラー。 */
export class RequestError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

interface DayLogEntry {
  day: number;
  roadStates: Record<string, RoadState>;
  results: Record<string, DayResult>;
  inventoryStart: Record<string, Record<number, number>>;
}

export class MatchSession {
  private readonly matchByTeam = new Map<string, Match>();
  private readonly teamByToken = new Map<string, string>();
  private readonly assignmentsByTeam = new Map<string, AgentAssignment[]>();
  readonly teamIds: string[];

  /** 全チームが揃うべき現在日 (1-indexed)。 */
  private globalDay = 1;
  /** globalDay に提出済みのチーム集合。 */
  private readonly submittedThisDay = new Set<string>();
  /** globalDay の各チーム滞在ステップ。 */
  private readonly stayThisDay = new Map<string, Record<string, number>>();
  /** globalDay の各チーム DayResult / 開始在庫（集計確定時に daysLog へ移す）。 */
  private readonly resultThisDay = new Map<string, DayResult>();
  private readonly invThisDay = new Map<string, Record<number, number>>();
  private readonly daysLog: DayLogEntry[] = [];

  constructor(
    readonly id: string,
    readonly config: MatchConfig,
    teams: TeamSpec[],
  ) {
    this.teamIds = teams.map((t) => t.teamId);
    for (const t of teams) {
      if (this.teamByToken.has(t.token)) {
        throw new RequestError(`token が重複しています: ${t.token}`);
      }
      this.teamByToken.set(t.token, t.teamId);
      // 既定割当で Match を先行生成（/assign で上書き可能）。
      const assign = defaultAssignments(config);
      this.assignmentsByTeam.set(t.teamId, assign);
      this.matchByTeam.set(t.teamId, new Match(config, assign, t.teamId));
    }
  }

  get finished(): boolean {
    return this.globalDay > this.config.days;
  }

  private teamFor(token: string): string {
    const teamId = this.teamByToken.get(token);
    if (teamId === undefined) throw new RequestError('無効な token です', 401);
    return teamId;
  }

  /** マップ構成を返す。 */
  getConfig(token: string): { config: MatchConfig; agents: AgentConfig[] } {
    this.teamFor(token);
    return { config: this.config, agents: this.config.agents };
  }

  /** タイプ割当を設定（試合開始前のみ）。 */
  assign(token: string, assignments: AgentAssignment[]): void {
    const teamId = this.teamFor(token);
    if (this.globalDay > 1 || this.submittedThisDay.has(teamId)) {
      throw new RequestError('試合開始後は割当を変更できません');
    }
    if (!Array.isArray(assignments)) throw new SubmissionError('assignments が配列ではありません');
    const validIds = new Set(this.config.agents.map((a) => a.id));
    const seen = new Set<number>();
    for (const a of assignments) {
      if (
        !a ||
        typeof a.agentId !== 'number' ||
        (a.type !== 'patrol' && a.type !== 'supply')
      ) {
        throw new SubmissionError('assignment の形式が不正です');
      }
      if (!validIds.has(a.agentId)) throw new SubmissionError(`未知の agentId: ${a.agentId}`);
      seen.add(a.agentId);
    }
    if (seen.size !== validIds.size) {
      throw new SubmissionError('全エージェントのタイプ指定が必要です');
    }
    this.assignmentsByTeam.set(teamId, assignments);
    this.matchByTeam.set(teamId, new Match(this.config, assignments, teamId));
  }

  /** 当日開始情報（自チーム分）。waiting=他チーム待ち。 */
  getDayInfo(token: string): DayStartInfo & { finished: boolean; waiting: boolean } {
    const teamId = this.teamFor(token);
    const match = this.matchByTeam.get(teamId)!;
    if (this.finished) {
      return {
        day: this.config.days,
        roadStates: {},
        agents: [],
        inventory: {},
        finished: true,
        waiting: false,
      };
    }
    if (match.currentDay !== this.globalDay) {
      // 既に当日提出済み → 他チーム待ち。道路状態は未確定なので返さない。
      return {
        day: this.globalDay,
        roadStates: {},
        agents: [],
        inventory: {},
        finished: false,
        waiting: true,
      };
    }
    return { ...match.getDayStartInfo(), finished: false, waiting: false };
  }

  private validateSubmission(submission: unknown): DaySubmission {
    if (!submission || typeof submission !== 'object') {
      throw new SubmissionError('submission がオブジェクトではありません');
    }
    const s = submission as { actions?: unknown };
    if (!Array.isArray(s.actions)) throw new SubmissionError('actions が配列ではありません');
    const maxActions = this.config.agents.length;
    if (s.actions.length > maxActions) {
      throw new SubmissionError('actions の数が過大です');
    }
    const maxCommands = this.config.stepsPerDay + 1; // move は最低1ステップ消費
    for (const a of s.actions) {
      if (!a || typeof a !== 'object') throw new SubmissionError('action の形式が不正です');
      const act = a as { agentId?: unknown; commands?: unknown };
      if (typeof act.agentId !== 'number') throw new SubmissionError('agentId が不正です');
      if (!Array.isArray(act.commands)) throw new SubmissionError('commands が配列ではありません');
      if (act.commands.length > maxCommands) {
        throw new SubmissionError('commands の数が過大です');
      }
      for (const c of act.commands) {
        if (!c || typeof c !== 'object') throw new SubmissionError('command の形式が不正です');
        const cmd = c as { type?: unknown; to?: unknown; steps?: unknown };
        if (cmd.type === 'move') {
          const to = cmd.to as { q?: unknown; r?: unknown } | undefined;
          if (!to || typeof to.q !== 'number' || typeof to.r !== 'number') {
            throw new SubmissionError('move.to が不正です');
          }
        } else if (cmd.type === 'wait') {
          if (typeof cmd.steps !== 'number') throw new SubmissionError('wait.steps が不正です');
        } else {
          throw new SubmissionError('未知の command.type です');
        }
      }
    }
    return submission as DaySubmission;
  }

  /** 当日の回答を提出。全チーム提出で翌日へ進める。 */
  submit(
    token: string,
    submission: unknown,
    responseTimeMs = 0,
  ): { result: DayResult; valid: boolean } {
    const teamId = this.teamFor(token);
    const match = this.matchByTeam.get(teamId)!;
    if (this.finished) throw new RequestError('試合は既に終了しています');
    if (match.currentDay !== this.globalDay || this.submittedThisDay.has(teamId)) {
      throw new RequestError('この日は既に提出済みです（他チーム待ち）', 409);
    }
    const parsed = this.validateSubmission(submission);

    // 提出前の在庫を記録（リプレイ用）。
    const inventoryStart = { ...match.getDayStartInfo().inventory };
    const result = match.submitDay(parsed, responseTimeMs);

    this.submittedThisDay.add(teamId);
    this.stayThisDay.set(teamId, result.stayStepsByCell);
    this.resultThisDay.set(teamId, result);
    this.invThisDay.set(teamId, inventoryStart);

    if (this.submittedThisDay.size === this.teamIds.length) {
      this.finalizeDay();
    }
    return { result, valid: true };
  }

  /** 全チーム提出が揃った日の集計・外部滞在注入・翌日移行。 */
  private finalizeDay(): void {
    const day = this.globalDay;
    // 各チームへ「自分以外の合計滞在」を注入。
    for (const teamId of this.teamIds) {
      const others: Array<Record<string, number>> = [];
      for (const [tid, stay] of this.stayThisDay) {
        if (tid !== teamId) others.push(stay);
      }
      this.matchByTeam.get(teamId)!.setExternalStay(day, sumStay(...others));
    }

    const results: Record<string, DayResult> = {};
    const inventoryStart: Record<string, Record<number, number>> = {};
    for (const teamId of this.teamIds) {
      results[teamId] = this.resultThisDay.get(teamId)!;
      inventoryStart[teamId] = this.invThisDay.get(teamId)!;
    }
    // 道路状態は全チーム共通なので任意チームのものを採用。
    const anyResult = results[this.teamIds[0]];
    this.daysLog.push({
      day,
      roadStates: anyResult.roadStates,
      results,
      inventoryStart,
    });

    this.submittedThisDay.clear();
    this.stayThisDay.clear();
    this.resultThisDay.clear();
    this.invThisDay.clear();
    this.globalDay += 1;
  }

  private scores(): TeamScore[] {
    return this.teamIds.map((t) => this.matchByTeam.get(t)!.getScore());
  }

  /** 公開状況（順位）。 */
  status(): {
    day: number;
    finished: boolean;
    ranking: Array<{
      rank: number;
      teamId: string;
      typeCount: number;
      typeCountCumulative: number;
      totalBalls: number;
    }>;
  } {
    const ranked = rankTeams(this.scores());
    return {
      day: Math.min(this.globalDay, this.config.days),
      finished: this.finished,
      ranking: ranked.map((r) => ({
        rank: r.rank,
        teamId: r.score.teamId,
        typeCount: r.score.typeCount,
        typeCountCumulative: r.score.typeCountCumulative,
        totalBalls: r.score.totalBalls,
      })),
    };
  }

  /** フルリプレイ（CONTRACT §4）。 */
  replay(): MatchReplay {
    const scores = this.scores();
    const ranking = rankTeams(scores).map((r) => ({ rank: r.rank, teamId: r.score.teamId }));
    const assignments: Record<string, AgentAssignment[]> = {};
    for (const t of this.teamIds) assignments[t] = this.assignmentsByTeam.get(t)!;
    return {
      config: this.config,
      teams: this.teamIds.slice(),
      assignments,
      days: this.daysLog.map((d) => ({
        day: d.day,
        roadStates: d.roadStates,
        results: d.results,
        inventoryStart: d.inventoryStart,
      })),
      scores,
      ranking,
    };
  }
}

/** 複数試合を保持するストア。 */
export class MatchStore {
  private readonly sessions = new Map<string, MatchSession>();
  private counter = 0;

  create(config: MatchConfig, teams: TeamSpec[]): MatchSession {
    if (teams.length === 0) throw new RequestError('teams が空です');
    this.counter += 1;
    const id = `m${this.counter}-${Math.random().toString(36).slice(2, 8)}`;
    const session = new MatchSession(id, config, teams);
    this.sessions.set(id, session);
    return session;
  }

  get(id: string): MatchSession {
    const s = this.sessions.get(id);
    if (!s) throw new RequestError('試合が見つかりません', 404);
    return s;
  }
}

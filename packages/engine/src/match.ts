/**
 * 単一チームの試合オーケストレーション。
 * 日ごとに: 道路状態決定 → 在庫補充 → 回答受付 → シミュレーション → 状態遷移。
 */
import type {
  AgentAssignment,
  AgentType,
  DayResult,
  DaySubmission,
  Hex,
  MatchConfig,
  RoadState,
  TeamScore,
} from './types.js';
import { GameMap } from './map.js';
import { simulateDay, type AgentRuntime } from './simulate.js';
import { allSmooth, computeRoadStates, sumStay } from './traffic.js';

/** プレイヤーへ渡す日開始情報。 */
export interface DayStartInfo {
  day: number;
  roadStates: Record<string, RoadState>;
  agents: Array<{ agentId: number; type: AgentType; pos: Hex; fuel?: number }>;
  /** スポットID -> この日の在庫（=最大在庫）。 */
  inventory: Record<number, number>;
}

export class Match {
  readonly map: GameMap;
  private readonly typeByAgent = new Map<number, AgentType>();
  private readonly positions = new Map<number, Hex>();
  private readonly fuels = new Map<number, number>();
  private readonly dayResults: DayResult[] = [];
  /** 各日の自チーム滞在ステップ (index = day-1)。 */
  private readonly ownStay: Array<Record<string, number>> = [];
  /** 各日の他チーム合算滞在ステップ (交通量に加算, index = day-1)。 */
  private readonly externalStay: Array<Record<string, number>> = [];

  constructor(
    readonly config: MatchConfig,
    assignments: AgentAssignment[],
    readonly teamId = 'team',
  ) {
    this.map = new GameMap(config.cells, config.spots);
    for (const a of assignments) this.typeByAgent.set(a.agentId, a.type);
    // 初期化: 位置=構成の初期位置, 燃料=満タン(巡回車)。
    for (const agent of config.agents) {
      this.positions.set(agent.id, agent.start);
      const type = this.typeByAgent.get(agent.id);
      if (type === undefined) throw new Error(`エージェント ${agent.id} のタイプ未指定`);
      if (type === 'patrol') this.fuels.set(agent.id, config.maxFuel);
    }
  }

  /** 現在の日番号 (1-indexed)。次に提出すべき日。 */
  get currentDay(): number {
    return this.dayResults.length + 1;
  }

  get finished(): boolean {
    return this.dayResults.length >= this.config.days;
  }

  /** 他チームの滞在ステップを注入（サーバーが複数チーム集計に使用）。 */
  setExternalStay(day: number, stay: Record<string, number>): void {
    this.externalStay[day - 1] = stay;
  }

  /** 当日の道路状態を計算する。 */
  private roadStatesForDay(day: number): Record<string, RoadState> {
    if (day <= 1) return allSmooth(this.map);
    const t = {
      congestionThreshold: this.config.congestionThreshold,
      jamThreshold: this.config.jamThreshold,
      teamCount: this.config.teamCount,
    };
    if (day === 2) {
      const agg = sumStay(this.ownStay[0], this.externalStay[0]);
      return computeRoadStates(this.map, agg, t);
    }
    // 前日 (day-1) と 前々日 (day-2)
    const agg = sumStay(
      this.ownStay[day - 2],
      this.externalStay[day - 2],
      this.ownStay[day - 3],
      this.externalStay[day - 3],
    );
    return computeRoadStates(this.map, agg, t);
  }

  /** 当日の開始情報（回答前）を返す。 */
  getDayStartInfo(): DayStartInfo {
    const day = this.currentDay;
    const inventory: Record<number, number> = {};
    for (const s of this.config.spots) inventory[s.id] = s.maxInventory;
    return {
      day,
      roadStates: this.roadStatesForDay(day),
      agents: this.config.agents.map((a) => {
        const type = this.typeByAgent.get(a.id)!;
        return {
          agentId: a.id,
          type,
          pos: this.positions.get(a.id)!,
          fuel: type === 'patrol' ? this.fuels.get(a.id) : undefined,
        };
      }),
      inventory,
    };
  }

  /** 当日の回答を提出してシミュレーションを進める。 */
  submitDay(submission: DaySubmission, responseTimeMs = 0): DayResult {
    if (this.finished) throw new Error('試合は既に終了しています');
    const day = this.currentDay;
    const roadStates = this.roadStatesForDay(day);

    // 在庫を最大まで補充。
    const inventory: Record<number, number> = {};
    for (const s of this.config.spots) inventory[s.id] = s.maxInventory;

    const commandsByAgent = new Map(submission.actions.map((a) => [a.agentId, a.commands]));
    const runtimes: AgentRuntime[] = this.config.agents.map((a) => {
      const type = this.typeByAgent.get(a.id)!;
      return {
        agentId: a.id,
        type,
        startPos: this.positions.get(a.id)!,
        startFuel: type === 'patrol' ? this.fuels.get(a.id)! : 0,
        commands: commandsByAgent.get(a.id) ?? [],
      };
    });

    const out = simulateDay({
      map: this.map,
      roadStates,
      stepsPerDay: this.config.stepsPerDay,
      maxFuel: this.config.maxFuel,
      agents: runtimes,
      inventory,
    });

    // 状態遷移: 位置・燃料を更新。
    for (const r of out.agents) {
      this.positions.set(r.agentId, r.endPos);
      if (r.type === 'patrol' && r.endFuel !== undefined) this.fuels.set(r.agentId, r.endFuel);
    }
    this.ownStay[day - 1] = out.stayStepsByCell;

    const dayTypeCount = Object.values(out.dayCollected).filter((v) => v > 0).length;
    const result: DayResult = {
      day,
      roadStates,
      agents: out.agents,
      stayStepsByCell: out.stayStepsByCell,
      dayCollected: out.dayCollected,
      dayTypeCount,
    };
    // responseTime を格納（DayResult には持たせず TeamScore 側で集計するため一時保持）。
    this.responseTimes.push(responseTimeMs);
    this.dayResults.push(result);
    return result;
  }

  private readonly responseTimes: number[] = [];

  /** 試合を通じた集計スコア。 */
  getScore(): TeamScore {
    const ballsBySeries: Record<number, number> = {};
    let typeCountCumulative = 0;
    let totalBalls = 0;
    for (const d of this.dayResults) {
      typeCountCumulative += d.dayTypeCount;
      for (const [series, balls] of Object.entries(d.dayCollected)) {
        ballsBySeries[Number(series)] = (ballsBySeries[Number(series)] ?? 0) + balls;
        totalBalls += balls;
      }
    }
    const typeCount = Object.values(ballsBySeries).filter((v) => v > 0).length;
    return {
      teamId: this.teamId,
      typeCount,
      typeCountCumulative,
      totalBalls,
      totalResponseTimeMs: this.responseTimes.reduce((a, b) => a + b, 0),
      ballsBySeries,
      days: this.dayResults.slice(),
    };
  }

  /** 現在の位置スナップショット（可視化・デバッグ用）。 */
  snapshotPositions(): Record<number, Hex> {
    return Object.fromEntries(this.positions);
  }
}

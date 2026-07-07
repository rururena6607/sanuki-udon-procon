/**
 * サーバーレス対応の試合ストア。
 *
 * Vercel の関数はステートレスなので、Match インスタンスをメモリに保持できない。
 * エンジンは決定的なので、試合状態を「マップ構成 + 各チームの提出アクションの追記ログ」
 * として保存し、リクエストごとに MatchSession を再構築（リプレイ）する。
 *
 * 保存先:
 *  - 環境変数 (UPSTASH_REDIS_REST_URL/TOKEN もしくは Vercel KV の KV_REST_API_URL/TOKEN) があれば
 *    Upstash Redis（本番・複数インスタンスで安全）。
 *  - 無ければ globalThis 上のメモリ（ローカル開発・単一インスタンス用フォールバック）。
 */
import 'server-only';
import type { AgentAssignment, DaySubmission, MatchConfig } from '@udon/engine';
import { MatchSession, type TeamSpec } from '@udon/server/lib';

export interface SubmissionEntry {
  token: string;
  submission: DaySubmission;
  responseTimeMs: number;
}
export interface MatchMeta {
  config: MatchConfig;
  teams: TeamSpec[];
}

interface Backend {
  createMatch(id: string, meta: MatchMeta): Promise<void>;
  getMeta(id: string): Promise<MatchMeta | null>;
  setAssignment(id: string, teamId: string, a: AgentAssignment[]): Promise<void>;
  getAssignments(id: string): Promise<Record<string, AgentAssignment[]>>;
  appendSubmission(id: string, e: SubmissionEntry): Promise<void>;
  getSubmissions(id: string): Promise<SubmissionEntry[]>;
}

// --- メモリバックエンド --------------------------------------------------

interface MemoryStore {
  meta: Map<string, MatchMeta>;
  assign: Map<string, Record<string, AgentAssignment[]>>;
  subs: Map<string, SubmissionEntry[]>;
}

function memoryStore(): MemoryStore {
  const g = globalThis as unknown as { __udonStore?: MemoryStore };
  if (!g.__udonStore) {
    g.__udonStore = { meta: new Map(), assign: new Map(), subs: new Map() };
  }
  return g.__udonStore;
}

class MemoryBackend implements Backend {
  async createMatch(id: string, meta: MatchMeta): Promise<void> {
    const s = memoryStore();
    s.meta.set(id, meta);
    s.assign.set(id, {});
    s.subs.set(id, []);
  }
  async getMeta(id: string): Promise<MatchMeta | null> {
    return memoryStore().meta.get(id) ?? null;
  }
  async setAssignment(id: string, teamId: string, a: AgentAssignment[]): Promise<void> {
    const s = memoryStore();
    const cur = s.assign.get(id) ?? {};
    cur[teamId] = a;
    s.assign.set(id, cur);
  }
  async getAssignments(id: string): Promise<Record<string, AgentAssignment[]>> {
    return memoryStore().assign.get(id) ?? {};
  }
  async appendSubmission(id: string, e: SubmissionEntry): Promise<void> {
    const s = memoryStore();
    const cur = s.subs.get(id) ?? [];
    cur.push(e);
    s.subs.set(id, cur);
  }
  async getSubmissions(id: string): Promise<SubmissionEntry[]> {
    return memoryStore().subs.get(id) ?? [];
  }
}

// --- Redis バックエンド (Upstash / Vercel KV) ---------------------------

type RedisClient = {
  set(key: string, value: unknown): Promise<unknown>;
  get<T>(key: string): Promise<T | null>;
  hset(key: string, kv: Record<string, unknown>): Promise<unknown>;
  hgetall<T>(key: string): Promise<T | null>;
  rpush(key: string, ...values: unknown[]): Promise<unknown>;
  lrange<T>(key: string, start: number, end: number): Promise<T[]>;
};

class RedisBackend implements Backend {
  constructor(private readonly r: RedisClient) {}
  private metaKey(id: string) { return `udon:match:${id}:meta`; }
  private assignKey(id: string) { return `udon:match:${id}:assign`; }
  private subsKey(id: string) { return `udon:match:${id}:subs`; }

  async createMatch(id: string, meta: MatchMeta): Promise<void> {
    await this.r.set(this.metaKey(id), meta);
  }
  async getMeta(id: string): Promise<MatchMeta | null> {
    return await this.r.get<MatchMeta>(this.metaKey(id));
  }
  async setAssignment(id: string, teamId: string, a: AgentAssignment[]): Promise<void> {
    await this.r.hset(this.assignKey(id), { [teamId]: a });
  }
  async getAssignments(id: string): Promise<Record<string, AgentAssignment[]>> {
    return (await this.r.hgetall<Record<string, AgentAssignment[]>>(this.assignKey(id))) ?? {};
  }
  async appendSubmission(id: string, e: SubmissionEntry): Promise<void> {
    await this.r.rpush(this.subsKey(id), e);
  }
  async getSubmissions(id: string): Promise<SubmissionEntry[]> {
    return await this.r.lrange<SubmissionEntry>(this.subsKey(id), 0, -1);
  }
}

// --- バックエンド選択 ----------------------------------------------------

let backendPromise: Promise<Backend> | null = null;

async function getBackend(): Promise<Backend> {
  if (backendPromise) return backendPromise;
  backendPromise = (async () => {
    const upstashUrl = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
    const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
    if (upstashUrl && upstashToken) {
      const { Redis } = await import('@upstash/redis');
      const client = new Redis({ url: upstashUrl, token: upstashToken }) as unknown as RedisClient;
      return new RedisBackend(client);
    }
    return new MemoryBackend();
  })();
  return backendPromise;
}

/** KV が構成されているか（本番の永続性が有効か）。 */
export function isPersistent(): boolean {
  return Boolean(
    (process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL) &&
      (process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN),
  );
}

// --- 高レベル操作 --------------------------------------------------------

function genId(): string {
  return `m${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function createMatch(config: MatchConfig, teams: TeamSpec[]): Promise<string> {
  const backend = await getBackend();
  const id = genId();
  await backend.createMatch(id, { config, teams });
  return id;
}

export interface LoadedMatch {
  session: MatchSession;
  meta: MatchMeta;
}

/**
 * 保存された構成・割当・提出ログから MatchSession を決定的に再構築する。
 * 見つからなければ null。
 */
export async function loadMatch(id: string): Promise<LoadedMatch | null> {
  const backend = await getBackend();
  const meta = await backend.getMeta(id);
  if (!meta) return null;

  const session = new MatchSession(id, meta.config, meta.teams);
  const tokenByTeam = new Map(meta.teams.map((t) => [t.teamId, t.token]));

  const assigns = await backend.getAssignments(id);
  for (const [teamId, a] of Object.entries(assigns)) {
    const token = tokenByTeam.get(teamId);
    if (token) session.assign(token, a);
  }

  const subs = await backend.getSubmissions(id);
  for (const e of subs) {
    session.submit(e.token, e.submission, e.responseTimeMs);
  }
  return { session, meta };
}

export async function persistAssignment(
  id: string,
  teamId: string,
  a: AgentAssignment[],
): Promise<void> {
  const backend = await getBackend();
  await backend.setAssignment(id, teamId, a);
}

export async function persistSubmission(id: string, e: SubmissionEntry): Promise<void> {
  const backend = await getBackend();
  await backend.appendSubmission(id, e);
}

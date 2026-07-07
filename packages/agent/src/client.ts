/**
 * HTTP クライアント — CONTRACT §3 のエンドポイントを叩く薄いラッパ。
 * Node 25 のグローバル fetch を使用（追加依存なし）。
 */
import type {
  AgentAssignment,
  AgentConfig,
  DayResult,
  DayStartInfo,
  DaySubmission,
  MatchConfig,
} from '@udon/engine';

export interface ConfigResponse {
  config: MatchConfig;
  agents: AgentConfig[];
}

export type DayResponse = DayStartInfo & { finished: boolean };

export interface SubmitResponse {
  result: DayResult;
  valid: boolean;
}

export interface StatusResponse {
  day: number;
  finished: boolean;
  ranking: Array<{ rank: number; teamId: string; [k: string]: unknown }>;
}

export class MatchClient {
  constructor(
    private readonly baseUrl: string,
    private readonly matchId: string,
    private readonly token: string,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  private async json<T>(res: Response): Promise<T> {
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} ${res.statusText}: ${body}`);
    }
    return (await res.json()) as T;
  }

  private q(path: string): string {
    const sep = path.includes('?') ? '&' : '?';
    return `${this.baseUrl}${path}${sep}token=${encodeURIComponent(this.token)}`;
  }

  async health(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/health`);
      const body = (await res.json()) as { ok?: boolean };
      return res.ok && body.ok === true;
    } catch {
      return false;
    }
  }

  async getConfig(): Promise<ConfigResponse> {
    const res = await fetch(this.q(`/api/match/${this.matchId}/config`));
    return this.json<ConfigResponse>(res);
  }

  async assign(assignments: AgentAssignment[]): Promise<void> {
    const res = await fetch(`${this.baseUrl}/api/match/${this.matchId}/assign`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: this.token, assignments }),
    });
    await this.json<{ ok: boolean }>(res);
  }

  async getDay(): Promise<DayResponse> {
    const res = await fetch(this.q(`/api/match/${this.matchId}/day`));
    return this.json<DayResponse>(res);
  }

  async submitDay(submission: DaySubmission): Promise<SubmitResponse> {
    const res = await fetch(`${this.baseUrl}/api/match/${this.matchId}/day`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: this.token, submission }),
    });
    return this.json<SubmitResponse>(res);
  }

  async getStatus(): Promise<StatusResponse> {
    const res = await fetch(`${this.baseUrl}/api/match/${this.matchId}/status`);
    return this.json<StatusResponse>(res);
  }
}

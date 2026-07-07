/**
 * Express アプリ本体（CONTRACT §3 の全エンドポイント）。
 * listen は index.ts で行う（テスト容易性のため app を分離）。
 */
import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import { generateMap } from '@udon/engine';
import type { MapGenOptions } from '@udon/engine';
import { MatchStore, RequestError, SubmissionError, type TeamSpec } from './store.js';

export function createApp(): express.Express {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  const store = new MatchStore();

  // token はクエリまたはボディから取得。
  const tokenOf = (req: Request): string => {
    const q = req.query.token;
    if (typeof q === 'string') return q;
    const b = (req.body ?? {}) as { token?: unknown };
    if (typeof b.token === 'string') return b.token;
    throw new RequestError('token が必要です', 401);
  };

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // 試合作成（管理）。
  app.post('/api/match', (req, res) => {
    const body = (req.body ?? {}) as {
      mapOptions?: MapGenOptions;
      teams?: Array<{ teamId?: unknown; token?: unknown }>;
    };
    if (!Array.isArray(body.teams) || body.teams.length === 0) {
      throw new SubmissionError('teams が必要です');
    }
    const teams: TeamSpec[] = body.teams.map((t, i) => {
      if (!t || typeof t.teamId !== 'string' || typeof t.token !== 'string') {
        throw new SubmissionError(`teams[${i}] の形式が不正です`);
      }
      return { teamId: t.teamId, token: t.token };
    });
    // 交通量平均のため teamCount をチーム数に一致させる。
    const config = generateMap({ ...body.mapOptions, teamCount: teams.length });
    const session = store.create(config, teams);
    res.json({ matchId: session.id });
  });

  // マップ構成取得。
  app.get('/api/match/:id/config', (req, res) => {
    const session = store.get(req.params.id);
    res.json(session.getConfig(tokenOf(req)));
  });

  // タイプ指定。
  app.post('/api/match/:id/assign', (req, res) => {
    const session = store.get(req.params.id);
    const body = (req.body ?? {}) as { assignments?: unknown };
    session.assign(tokenOf(req), body.assignments as never);
    res.json({ ok: true });
  });

  // 当日開始情報。
  app.get('/api/match/:id/day', (req, res) => {
    const session = store.get(req.params.id);
    res.json(session.getDayInfo(tokenOf(req)));
  });

  // 当日回答提出。
  app.post('/api/match/:id/day', (req, res) => {
    const session = store.get(req.params.id);
    const body = (req.body ?? {}) as { submission?: unknown; responseTimeMs?: unknown };
    const rt = typeof body.responseTimeMs === 'number' ? body.responseTimeMs : 0;
    const out = session.submit(tokenOf(req), body.submission, rt);
    res.json({ result: out.result, valid: out.valid });
  });

  // 公開状況。
  app.get('/api/match/:id/status', (req, res) => {
    const session = store.get(req.params.id);
    res.json(session.status());
  });

  // フルリプレイ。
  app.get('/api/match/:id/replay', (req, res) => {
    const session = store.get(req.params.id);
    res.json(session.replay());
  });

  // エラーハンドラ: SubmissionError → 400 valid:false, RequestError → status。
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SubmissionError) {
      res.status(400).json({ valid: false, error: err.message });
      return;
    }
    if (err instanceof RequestError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    // engine 由来の例外なども 400 として返す。
    res.status(400).json({ error: message });
  });

  return app;
}

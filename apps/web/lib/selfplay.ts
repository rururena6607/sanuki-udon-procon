/**
 * 自己対戦リプレイ生成。組み込みボット同士で1試合を回し MatchReplay を返す。
 * /api/replay から呼ばれ、ビジュアライザに与えるデータを生成する。
 */
import 'server-only';
import { generateMap, type MapGenOptions } from '@udon/engine';
import { MatchSession, makeBotContext, planDay, type MatchReplay } from '@udon/server/lib';

export interface SelfPlayOptions {
  seed?: number;
  teams?: number;
  days?: number;
  agentCount?: number;
  spotCount?: number;
  radius?: number;
  seriesCount?: number;
  stepsPerDay?: number;
  maxFuel?: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function generateSelfPlay(opts: SelfPlayOptions = {}): MatchReplay {
  const teamCount = clamp(Math.round(opts.teams ?? 3), 2, 4);
  // undefined を渡すと generateMap の既定値をクロバーしてしまうため、定義済みキーのみ設定する。
  const mapOptions: MapGenOptions = { seed: opts.seed ?? 7, teamCount };
  if (opts.days !== undefined) mapOptions.days = clamp(Math.round(opts.days), 1, 12);
  if (opts.agentCount !== undefined) mapOptions.agentCount = clamp(Math.round(opts.agentCount), 3, 8);
  if (opts.spotCount !== undefined) mapOptions.spotCount = clamp(Math.round(opts.spotCount), 1, 40);
  if (opts.radius !== undefined) mapOptions.radius = clamp(Math.round(opts.radius), 3, 7);
  if (opts.seriesCount !== undefined) mapOptions.seriesCount = opts.seriesCount;
  if (opts.stepsPerDay !== undefined) mapOptions.stepsPerDay = opts.stepsPerDay;
  if (opts.maxFuel !== undefined) mapOptions.maxFuel = opts.maxFuel;
  const config = generateMap(mapOptions);

  const teams = Array.from({ length: teamCount }, (_, i) => ({
    teamId: `bot${i + 1}`,
    token: `tok${i + 1}`,
  }));
  const session = new MatchSession('selfplay', config, teams);
  const ctx = makeBotContext(config);

  let guard = 0;
  while (!session.finished && guard++ < config.days + 2) {
    for (const t of teams) {
      const info = session.getDayInfo(t.token);
      if (info.finished || info.waiting) continue;
      session.submit(t.token, planDay(ctx, info), 0);
    }
  }
  return session.replay();
}

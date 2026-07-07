/**
 * 自己対戦リプレイ生成。
 *
 * 組み込みの簡易ボット（2〜4チーム）で1試合を最後まで回し、
 * CONTRACT §4 の MatchReplay JSON を書き出す。
 *
 * 使い方:
 *   npm run replay --workspace packages/server -- [--out <path>] [--seed N]
 *                                                 [--days N] [--teams N]
 *                                                 [--agents N] [--spots N] [--radius N]
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateMap } from '@udon/engine';
import type { MapGenOptions } from '@udon/engine';
import { MatchSession, type TeamSpec } from './store.js';
import { makeBotContext, planDay, defaultAssignments } from './bot.js';

interface CliOptions {
  out: string;
  seed: number;
  days?: number;
  teams: number;
  agents?: number;
  spots?: number;
  radius?: number;
}

function parseArgs(argv: string[]): CliOptions {
  // 既定の出力先は packages/server/replay.json（visualizer の public にはしない）。
  const here = dirname(fileURLToPath(import.meta.url));
  const defaultOut = resolve(here, '..', 'replay.json');
  const opts: CliOptions = { out: defaultOut, seed: 1, teams: 3 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    switch (a) {
      case '--out':
        opts.out = resolve(process.cwd(), next());
        break;
      case '--seed':
        opts.seed = Number(next());
        break;
      case '--days':
        opts.days = Number(next());
        break;
      case '--teams':
        opts.teams = Math.max(2, Math.min(4, Number(next())));
        break;
      case '--agents':
        opts.agents = Number(next());
        break;
      case '--spots':
        opts.spots = Number(next());
        break;
      case '--radius':
        opts.radius = Number(next());
        break;
      default:
        if (a.startsWith('--')) console.warn(`[replay] 未知のオプション: ${a}`);
    }
  }
  return opts;
}

function main(): void {
  const opts = parseArgs(process.argv.slice(2));

  const teamSpecs: TeamSpec[] = [];
  for (let i = 0; i < opts.teams; i++) {
    teamSpecs.push({ teamId: `bot${i + 1}`, token: `tok-${i + 1}` });
  }

  const mapOptions: MapGenOptions = {
    seed: opts.seed,
    teamCount: teamSpecs.length,
  };
  if (opts.days !== undefined) mapOptions.days = opts.days;
  if (opts.agents !== undefined) mapOptions.agentCount = opts.agents;
  if (opts.spots !== undefined) mapOptions.spotCount = opts.spots;
  if (opts.radius !== undefined) mapOptions.radius = opts.radius;

  const config = generateMap(mapOptions);
  const session = new MatchSession('replay', config, teamSpecs);
  const botCtx = makeBotContext(config);

  // 各チームにタイプ割当（既定: 約2割 supply）。
  for (const t of teamSpecs) {
    session.assign(t.token, defaultAssignments(config));
  }

  // 全チームを日ごとにロックステップで進行させる。
  for (let day = 1; day <= config.days; day++) {
    for (const t of teamSpecs) {
      const info = session.getDayInfo(t.token);
      if (info.finished) break;
      const submission = planDay(botCtx, {
        day: info.day,
        roadStates: info.roadStates,
        agents: info.agents,
        inventory: info.inventory,
      });
      // 応答時間はダミー（ボットは高速）。
      session.submit(t.token, submission, 1);
    }
  }

  const replay = session.replay();
  mkdirSync(dirname(opts.out), { recursive: true });
  writeFileSync(opts.out, JSON.stringify(replay, null, 2), 'utf8');

  // ---- コンソール要約 ----
  const roadCells = config.cells.filter((c) => c.terrain === 'road').length;
  console.log('=== 自己対戦リプレイ 要約 ===');
  console.log(`出力先       : ${opts.out}`);
  console.log(`seed / days  : ${opts.seed} / ${config.days}`);
  console.log(`teams        : ${replay.teams.join(', ')}`);
  console.log(`radius spots : cells=${config.cells.length}, spots=${config.spots.length}, roads=${roadCells}`);

  // 日ごとの道路状態内訳（変化の確認）。
  console.log('--- 道路状態の推移 (smooth/congested/jam) ---');
  for (const d of replay.days) {
    const counts = { smooth: 0, congested: 0, jam: 0 };
    for (const st of Object.values(d.roadStates)) counts[st]++;
    console.log(
      `Day ${d.day}: smooth=${counts.smooth} congested=${counts.congested} jam=${counts.jam}`,
    );
  }
  const distinctStateSets = new Set(
    replay.days.map((d) =>
      JSON.stringify(Object.entries(d.roadStates).sort()),
    ),
  );
  console.log(`道路状態の異なる日パターン数: ${distinctStateSets.size} (>1 なら日で変化)`);

  console.log('--- スコア / 順位 ---');
  for (const r of replay.ranking) {
    const s = replay.scores.find((x) => x.teamId === r.teamId)!;
    console.log(
      `#${r.rank} ${r.teamId}: types=${s.typeCount} cumTypes=${s.typeCountCumulative} balls=${s.totalBalls}`,
    );
  }
  const maxBalls = Math.max(...replay.scores.map((s) => s.totalBalls));
  console.log(`最大 totalBalls: ${maxBalls} (>0 が必要)`);

  if (maxBalls <= 0) {
    console.error('[replay] 警告: どのチームも玉を獲得できませんでした。');
    process.exitCode = 1;
  }
  if (distinctStateSets.size <= 1) {
    console.error('[replay] 警告: 道路状態が全日で同一です。');
  }
}

main();

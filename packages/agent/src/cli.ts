/**
 * CLI — サーバーに接続して1試合を戦い切るサンプルクライアント。
 *
 *   npm run play -- --server http://localhost:8080 --match <id> --token <t>
 *
 * 流れ: config 取得 → タイプ割当 → 毎日 (day 情報取得 → 意思決定 → 検証 → 提出) を試合終了まで。
 */
import type { DaySubmission } from '@udon/engine';
import { MatchClient } from './client.js';
import { createBrainState, decideAssignments, decideDay } from './brain.js';
import { sanitize } from './validate.js';

interface Args {
  server: string;
  match: string;
  token: string;
}

function parseArgs(argv: string[]): Args {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
      out[key] = val;
    }
  }
  const server = out.server ?? 'http://localhost:8080';
  const match = out.match ?? '';
  const token = out.token ?? '';
  if (!match || !token) {
    console.error(
      'Usage: npm run play -- --server http://localhost:8080 --match <id> --token <t>',
    );
    process.exit(1);
  }
  return { server, match, token };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const client = new MatchClient(args.server, args.match, args.token);

  if (!(await client.health())) {
    console.warn(`[warn] health check に失敗: ${args.server} に到達できません（続行を試みます）`);
  }

  const { config, agents } = await client.getConfig();
  console.log(
    `[config] cells=${config.cells.length} spots=${config.spots.length} agents=${agents.length} days=${config.days} steps/day=${config.stepsPerDay} maxFuel=${config.maxFuel}`,
  );

  const assignments = decideAssignments(agents);
  await client.assign(assignments);
  const patrolN = assignments.filter((a) => a.type === 'patrol').length;
  const supplyN = assignments.filter((a) => a.type === 'supply').length;
  console.log(`[assign] 巡回車=${patrolN} 補給車=${supplyN}`);

  const state = createBrainState();
  let totalBalls = 0;

  while (true) {
    const day = await client.getDay();
    if (day.finished) break;

    const actions = decideDay(day, config, state);
    const { actions: safe, wasValid, reasons } = sanitize(config, day, actions);
    if (!wasValid) {
      console.warn(`[day ${day.day}] ローカル検証で無効を検出→修正: ${reasons.join('; ')}`);
    }

    const submission: DaySubmission = { actions: safe };
    const { result, valid } = await client.submitDay(submission);

    const seriesGot = Object.keys(result.dayCollected).filter(
      (s) => result.dayCollected[Number(s)] > 0,
    );
    const dayBalls = Object.values(result.dayCollected).reduce((a, b) => a + b, 0);
    totalBalls += dayBalls;
    console.log(
      `[day ${result.day}] valid=${valid} 種類=${result.dayTypeCount} 玉=${dayBalls} 系列=[${seriesGot.join(',')}] 累計玉=${totalBalls}`,
    );
  }

  try {
    const status = await client.getStatus();
    console.log(`[status] finished=${status.finished}`);
    for (const r of status.ranking) console.log(`  #${r.rank} ${r.teamId}`);
  } catch {
    /* status 取得失敗は致命的でない */
  }
  console.log(`[done] 累計玉数=${totalBalls} 獲得系列=${[...state.collectedSeries].sort((a, b) => a - b).join(',')}`);
}

main().catch((err) => {
  console.error('[fatal]', err);
  process.exit(1);
});

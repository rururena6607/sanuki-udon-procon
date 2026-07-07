/**
 * セルフチェック — サーバー無しで brain を自己対戦させる。
 *
 * `@udon/engine` の generateMap + Match を使い、複数の seed で1試合ずつ最後まで戦い、
 *   - 無効回答が0（全 AgentDayResult.invalid === false）
 *   - 種類数 > 0（distinct series）
 *   - 玉数 > 0
 * を assert する。最終スコアを表示。
 *
 *   npm run selfcheck --workspace packages/agent
 */
import { Match, generateMap } from '@udon/engine';
import { createBrainState, decideAssignments, decideDay } from './brain.js';
import { sanitize } from './validate.js';

interface SeedResult {
  seed: number;
  typeCount: number;
  totalBalls: number;
  typeCountCumulative: number;
  invalidCount: number;
}

function playOne(seed: number): SeedResult {
  const config = generateMap({ seed, teamCount: 1 });
  const assignments = decideAssignments(config.agents);
  const match = new Match(config, assignments, `self-${seed}`);
  const state = createBrainState();

  let invalidCount = 0;

  while (!match.finished) {
    const info = match.getDayStartInfo();
    const actions = decideDay(info, config, state);
    // 提出前に自前検証（無効があれば待機に差し替え）。brain は無効を出さない想定。
    const { actions: safe, wasValid, reasons } = sanitize(config, info, actions);
    if (!wasValid) {
      console.warn(`  [seed ${seed} day ${info.day}] 検証で無効検出: ${reasons.join('; ')}`);
    }
    const result = match.submitDay({ actions: safe });
    invalidCount += result.agents.filter((a) => a.invalid).length;
  }

  const score = match.getScore();
  return {
    seed,
    typeCount: score.typeCount,
    totalBalls: score.totalBalls,
    typeCountCumulative: score.typeCountCumulative,
    invalidCount,
  };
}

function main(): void {
  const seeds = [1, 2, 3, 7, 42, 100];
  const results: SeedResult[] = [];
  let failures = 0;

  console.log('=== selfcheck: 複数 seed で自己対戦 ===');
  for (const seed of seeds) {
    const r = playOne(seed);
    results.push(r);
    const ok = r.invalidCount === 0 && r.typeCount > 0 && r.totalBalls > 0;
    if (!ok) failures++;
    console.log(
      `seed=${String(seed).padStart(3)} | 無効=${r.invalidCount} 種類数=${r.typeCount} 玉数=${r.totalBalls} 種類累計=${r.typeCountCumulative} | ${ok ? 'OK' : 'FAIL'}`,
    );
  }

  // 集約 assert。
  const totalInvalid = results.reduce((a, r) => a + r.invalidCount, 0);
  const minType = Math.min(...results.map((r) => r.typeCount));
  const minBalls = Math.min(...results.map((r) => r.totalBalls));

  console.log('---');
  console.log(`合計無効回答=${totalInvalid} (期待:0)`);
  console.log(`最小 種類数=${minType} (期待:>0)`);
  console.log(`最小 玉数=${minBalls} (期待:>0)`);

  const assert = (cond: boolean, msg: string) => {
    if (!cond) {
      console.error(`ASSERT FAILED: ${msg}`);
      failures++;
    }
  };
  assert(totalInvalid === 0, '無効回答が存在する');
  assert(minType > 0, 'ある seed で種類数が0');
  assert(minBalls > 0, 'ある seed で玉数が0');

  if (failures > 0) {
    console.error(`\nselfcheck FAILED (${failures} 件)`);
    process.exit(1);
  }
  console.log('\nselfcheck PASSED: 無効0・種類数>0・玉数>0 を全 seed で確認');
}

main();

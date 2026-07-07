/**
 * 勝敗判定。優先順位（仕様書「勝敗判定」）:
 *  (1) 獲得うどんの種類数が多いチーム
 *  (2) 各日の種類数の累計が多いチーム
 *  (3) 玉数の総和が多いチーム
 *  (4) 有効回答の回答時間の累積が少ないチーム
 *  (5) それでも決まらなければ引き分け
 */
import type { TeamScore } from './types.js';

/**
 * a が b より上位なら負、下位なら正、同順位なら0を返す（Array.sort 互換）。
 */
export function compareTeams(a: TeamScore, b: TeamScore): number {
  if (a.typeCount !== b.typeCount) return b.typeCount - a.typeCount;
  if (a.typeCountCumulative !== b.typeCountCumulative) {
    return b.typeCountCumulative - a.typeCountCumulative;
  }
  if (a.totalBalls !== b.totalBalls) return b.totalBalls - a.totalBalls;
  if (a.totalResponseTimeMs !== b.totalResponseTimeMs) {
    return a.totalResponseTimeMs - b.totalResponseTimeMs; // 少ない方が上位
  }
  return 0; // 引き分け
}

export interface Ranking {
  rank: number; // 1-indexed。同順位は同じ rank。
  score: TeamScore;
}

/** チーム群を順位付けする。 */
export function rankTeams(scores: TeamScore[]): Ranking[] {
  const sorted = scores.slice().sort(compareTeams);
  const out: Ranking[] = [];
  let rank = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (i === 0 || compareTeams(sorted[i - 1], sorted[i]) !== 0) {
      rank = i + 1;
    }
    out.push({ rank, score: sorted[i] });
  }
  return out;
}

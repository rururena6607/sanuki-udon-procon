/**
 * 交通量と道路状態の計算。
 *
 * 交通量 = 対象日（前日・前々日）の道路セル滞在ステップ数を全チーム分合算し、チーム数で割った値。
 *  - traffic < 混雑基準値               → 順調 (smooth)
 *  - 混雑基準値 <= traffic < 渋滞基準値  → 混雑 (congested)
 *  - 渋滞基準値 <= traffic              → 渋滞 (jam)
 *
 * 1日目: 全道路 順調。
 * 2日目: 1日目の交通量のみで決定。
 * 3日目以降: 前日と前々日の交通量で決定。
 */
import type { RoadState } from './types.js';
import type { GameMap } from './map.js';
import { hexKey } from './hex.js';

export interface TrafficThresholds {
  congestionThreshold: number;
  jamThreshold: number;
  teamCount: number;
}

/** 交通量値から道路状態を判定。 */
export function stateForTraffic(traffic: number, t: TrafficThresholds): RoadState {
  if (traffic >= t.jamThreshold) return 'jam';
  if (traffic >= t.congestionThreshold) return 'congested';
  return 'smooth';
}

/**
 * 対象日の（全チーム合算済み）滞在ステップ数から、各道路セルの状態を計算する。
 * aggregatedStay: cellKey -> 対象日・全チーム合算の滞在ステップ数。
 */
export function computeRoadStates(
  map: GameMap,
  aggregatedStay: Record<string, number>,
  t: TrafficThresholds,
): Record<string, RoadState> {
  const states: Record<string, RoadState> = {};
  for (const cell of map.cells) {
    if (cell.terrain !== 'road') continue;
    const key = hexKey(cell.coord);
    const traffic = (aggregatedStay[key] ?? 0) / Math.max(1, t.teamCount);
    states[key] = stateForTraffic(traffic, t);
  }
  return states;
}

/** 全道路 順調（1日目）。 */
export function allSmooth(map: GameMap): Record<string, RoadState> {
  const states: Record<string, RoadState> = {};
  for (const cell of map.cells) {
    if (cell.terrain === 'road') states[hexKey(cell.coord)] = 'smooth';
  }
  return states;
}

/** 複数日・複数チームの滞在ステップを合算する補助。 */
export function sumStay(
  ...maps: Array<Record<string, number> | undefined>
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of maps) {
    if (!m) continue;
    for (const [k, v] of Object.entries(m)) out[k] = (out[k] ?? 0) + v;
  }
  return out;
}

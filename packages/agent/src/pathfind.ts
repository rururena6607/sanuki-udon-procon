/**
 * 経路探索 — 地形ステップ数（道路状態込み）を重みにしたダイクストラ。
 *
 * 重要なコスト規則（engine の simulate.ts と一致させる）:
 *  - あるセル A から隣接セル B へ move すると、A の地形に応じたステップ数と燃料を消費する
 *    （消費は「出発セル」基準。到達セルの地形ではない）。
 *  - よって辺 A->B のステップ重み = stepCost(A) 、燃料重み = fuelCost(A)。
 *  - 池 (pond) は進入不可。到達セルが passable でなければ辺は張らない。
 */
import type { GameMap, Hex, RoadState } from '@udon/engine';
import { ROAD_STEPS, TERRAIN_FUEL, TERRAIN_STEPS, hexKey, hexNeighbors } from '@udon/engine';

/** 出発セル pos の地形に応じた移動ステップ数（道路は状態依存）。 */
export function stepCost(
  map: GameMap,
  pos: Hex,
  roadStates: Record<string, RoadState>,
): number {
  const terrain = map.terrainAt(pos);
  if (terrain === 'road') return ROAD_STEPS[roadStates[hexKey(pos)] ?? 'smooth'];
  if (terrain === 'plain') return TERRAIN_STEPS.plain;
  if (terrain === 'mountain') return TERRAIN_STEPS.mountain;
  return Infinity; // pond / 未定義
}

/** 出発セル pos の地形に応じた燃料消費量。 */
export function fuelCost(map: GameMap, pos: Hex): number {
  const terrain = map.terrainAt(pos);
  if (terrain === 'plain') return TERRAIN_FUEL.plain;
  if (terrain === 'mountain') return TERRAIN_FUEL.mountain;
  if (terrain === 'road') return TERRAIN_FUEL.road;
  return Infinity;
}

export interface DijkstraResult {
  /** cellKey -> start からの最短ステップ数。 */
  dist: Map<string, number>;
  /** cellKey -> 最短経路上の直前セル（start は null）。 */
  prev: Map<string, Hex | null>;
}

/**
 * start から全 passable セルへの最短（ステップ数）ダイクストラ。
 * マップは小さい（半径数セル）ので線形探索の O(V^2) で十分。
 */
export function dijkstra(
  map: GameMap,
  roadStates: Record<string, RoadState>,
  start: Hex,
): DijkstraResult {
  const dist = new Map<string, number>();
  const prev = new Map<string, Hex | null>();
  const coordByKey = new Map<string, Hex>();
  const visited = new Set<string>();

  const startKey = hexKey(start);
  dist.set(startKey, 0);
  prev.set(startKey, null);
  coordByKey.set(startKey, start);

  while (true) {
    // 未訪問で dist 最小のセルを選ぶ。
    let curKey: string | undefined;
    let curDist = Infinity;
    for (const [k, d] of dist) {
      if (!visited.has(k) && d < curDist) {
        curDist = d;
        curKey = k;
      }
    }
    if (curKey === undefined) break;
    visited.add(curKey);

    const cur = coordByKey.get(curKey)!;
    const cost = stepCost(map, cur, roadStates);
    if (!Number.isFinite(cost)) continue; // pond からは出られない（通常ここには来ない）

    for (const nb of hexNeighbors(cur)) {
      if (!map.passable(nb)) continue; // 到達不可（池・盤外）
      const nk = hexKey(nb);
      const nd = curDist + cost;
      if (nd < (dist.get(nk) ?? Infinity)) {
        dist.set(nk, nd);
        prev.set(nk, cur);
        coordByKey.set(nk, nb);
      }
    }
  }

  return { dist, prev };
}

/**
 * target までの経路（セル列: start ... target）を復元する。到達不能なら null。
 */
export function reconstructCells(
  result: DijkstraResult,
  start: Hex,
  target: Hex,
): Hex[] | null {
  const targetKey = hexKey(target);
  if (!result.dist.has(targetKey)) return null;
  const cells: Hex[] = [];
  let cur: Hex | null = target;
  const startKey = hexKey(start);
  const guard = 10000;
  let i = 0;
  while (cur && i++ < guard) {
    cells.push(cur);
    if (hexKey(cur) === startKey) break;
    cur = result.prev.get(hexKey(cur)) ?? null;
  }
  cells.reverse();
  if (cells.length === 0 || hexKey(cells[0]) !== startKey) return null;
  return cells;
}

/** セル列（start 含む）を move コマンド列へ変換（start は現在地なので除く）。 */
export function cellsToMoves(cells: Hex[]): { type: 'move'; to: Hex }[] {
  const moves: { type: 'move'; to: Hex }[] = [];
  for (let i = 1; i < cells.length; i++) moves.push({ type: 'move', to: cells[i] });
  return moves;
}

/** 経路（start 含むセル列）の合計ステップ数と合計燃料を計算する。 */
export function pathCost(
  map: GameMap,
  roadStates: Record<string, RoadState>,
  cells: Hex[],
): { steps: number; fuel: number } {
  let steps = 0;
  let fuel = 0;
  // 各セル（最後の到達セルを除く）から出るコストを合算。
  for (let i = 0; i < cells.length - 1; i++) {
    steps += stepCost(map, cells[i], roadStates);
    fuel += fuelCost(map, cells[i]);
  }
  return { steps, fuel };
}

/**
 * 予算（残ステップ）内で辿れる経路の前半プレフィックスを返す。
 * 補給車が target へ届かない場合に「行けるところまで」進むのに使う。
 */
export function affordablePrefix(
  map: GameMap,
  roadStates: Record<string, RoadState>,
  cells: Hex[],
  stepBudget: number,
): Hex[] {
  const out: Hex[] = cells.length ? [cells[0]] : [];
  let used = 0;
  for (let i = 0; i < cells.length - 1; i++) {
    const c = stepCost(map, cells[i], roadStates);
    if (used + c > stepBudget) break;
    used += c;
    out.push(cells[i + 1]);
  }
  return out;
}

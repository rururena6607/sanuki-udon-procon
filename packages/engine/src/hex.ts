/**
 * 六角座標のユーティリティ (axial coordinates)。
 * 隣接方向は6方向。
 */
import type { Hex } from './types.js';

/** axial 座標の6方向の隣接オフセット。 */
export const HEX_DIRECTIONS: ReadonlyArray<Hex> = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

/** マップ格納・比較用の文字列キー。 */
export function hexKey(h: Hex): string {
  return `${h.q},${h.r}`;
}

export function hexFromKey(key: string): Hex {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
}

export function hexEquals(a: Hex, b: Hex): boolean {
  return a.q === b.q && a.r === b.r;
}

export function hexAdd(a: Hex, b: Hex): Hex {
  return { q: a.q + b.q, r: a.r + b.r };
}

/** 6近傍を返す。 */
export function hexNeighbors(h: Hex): Hex[] {
  return HEX_DIRECTIONS.map((d) => hexAdd(h, d));
}

/** a と b が隣接しているか。 */
export function hexAdjacent(a: Hex, b: Hex): boolean {
  return HEX_DIRECTIONS.some((d) => a.q + d.q === b.q && a.r + d.r === b.r);
}

/** axial 距離（六角距離）。 */
export function hexDistance(a: Hex, b: Hex): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  // cube 距離: (|dq| + |dr| + |dq+dr|) / 2
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

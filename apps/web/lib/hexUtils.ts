/** 六角座標 <-> ピクセル変換（pointy-top）とジオメトリ補助。 */
import type { Hex } from '@udon/engine';

/** pointy-top axial -> ピクセル中心。size = 六角の外接円半径。 */
export function hexToPixel(h: Hex, size: number): { x: number; y: number } {
  const x = size * (Math.sqrt(3) * h.q + (Math.sqrt(3) / 2) * h.r);
  const y = size * ((3 / 2) * h.r);
  return { x, y };
}

/** pointy-top 六角の6頂点（中心 (cx,cy)）。 */
export function hexCorners(cx: number, cy: number, size: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push([cx + size * Math.cos(angle), cy + size * Math.sin(angle)]);
  }
  return pts;
}

/** 2点の線形補間。 */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

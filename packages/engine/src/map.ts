/**
 * マップのラッパ。セル・スポットの高速参照を提供する。
 */
import type { Cell, Spot, TerrainType } from './types.js';
import { hexKey } from './hex.js';
import type { Hex } from './types.js';

export class GameMap {
  private readonly cellByKey = new Map<string, Cell>();
  private readonly spotById = new Map<number, Spot>();
  private readonly spotByKey = new Map<string, Spot>();

  constructor(
    readonly cells: Cell[],
    readonly spots: Spot[],
  ) {
    for (const c of cells) this.cellByKey.set(hexKey(c.coord), c);
    for (const s of spots) {
      this.spotById.set(s.id, s);
      this.spotByKey.set(hexKey(s.coord), s);
    }
  }

  cellAt(h: Hex): Cell | undefined {
    return this.cellByKey.get(hexKey(h));
  }

  terrainAt(h: Hex): TerrainType | undefined {
    return this.cellByKey.get(hexKey(h))?.terrain;
  }

  /** 進入可能か（マップ内かつ池でない）。 */
  passable(h: Hex): boolean {
    const t = this.terrainAt(h);
    return t !== undefined && t !== 'pond';
  }

  spotAt(h: Hex): Spot | undefined {
    return this.spotByKey.get(hexKey(h));
  }

  spot(id: number): Spot | undefined {
    return this.spotById.get(id);
  }

  /** 系列(種類)の総数。 */
  get seriesCount(): number {
    const set = new Set(this.spots.map((s) => s.series));
    return set.size;
  }
}

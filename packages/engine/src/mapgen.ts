/**
 * ランダム（かつ決定的）なマップ生成。サーバー・ビジュアライザ・テストで共用する。
 * 半径 R の六角形ボード (|q|,|r|,|q+r| <= R) を生成し、地形・道路・スポット・初期位置を配置する。
 */
import type { AgentConfig, Cell, Hex, MatchConfig, Spot, TerrainType } from './types.js';
import { hexKey, hexNeighbors } from './hex.js';
import { Rng } from './rng.js';

export interface MapGenOptions {
  seed?: number;
  /** 六角ボードの半径。 */
  radius?: number;
  /** エージェント数 (3〜8)。 */
  agentCount?: number;
  /** スポット数。 */
  spotCount?: number;
  /** 系列(種類)数。spotCount 以下。 */
  seriesCount?: number;
  days?: number;
  stepsPerDay?: number;
  maxFuel?: number;
  congestionThreshold?: number;
  jamThreshold?: number;
  teamCount?: number;
  /** 平地を山地にする割合。 */
  mountainRatio?: number;
  /** 平地を池にする割合。 */
  pondRatio?: number;
  /** 道路のランダムウォーク本数。 */
  roadSeeds?: number;
  /** 各道路ウォークの長さ。 */
  roadLength?: number;
}

const DEFAULTS: Required<MapGenOptions> = {
  seed: 1,
  radius: 5,
  agentCount: 5,
  spotCount: 10,
  seriesCount: 4,
  days: 6,
  stepsPerDay: 40,
  maxFuel: 15,
  congestionThreshold: 6,
  jamThreshold: 14,
  teamCount: 1,
  mountainRatio: 0.15,
  pondRatio: 0.08,
  roadSeeds: 3,
  roadLength: 14,
};

/** 半径 R の六角形ボードの全 axial 座標。 */
export function hexBoard(radius: number): Hex[] {
  const out: Hex[] = [];
  for (let q = -radius; q <= radius; q++) {
    for (let r = Math.max(-radius, -q - radius); r <= Math.min(radius, -q + radius); r++) {
      out.push({ q, r });
    }
  }
  return out;
}

/** passable セル群が連結かどうか（BFS）。 */
function isConnected(terrain: Map<string, TerrainType>): boolean {
  const passable = [...terrain.entries()].filter(([, t]) => t !== 'pond').map(([k]) => k);
  if (passable.length === 0) return true;
  const set = new Set(passable);
  const start = passable[0];
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.pop()!;
    const [q, r] = cur.split(',').map(Number);
    for (const n of hexNeighbors({ q, r })) {
      const k = hexKey(n);
      if (set.has(k) && !seen.has(k)) {
        seen.add(k);
        queue.push(k);
      }
    }
  }
  return seen.size === passable.length;
}

export function generateMap(options: MapGenOptions = {}): MatchConfig {
  const o = { ...DEFAULTS, ...options };
  const rng = new Rng(o.seed);
  const coords = hexBoard(o.radius);
  const terrain = new Map<string, TerrainType>();
  for (const c of coords) terrain.set(hexKey(c), 'plain');

  const inBoard = (h: Hex) => terrain.has(hexKey(h));

  // 道路: ランダムウォークで平地上に敷設。
  for (let s = 0; s < o.roadSeeds; s++) {
    let cur = rng.pick(coords);
    for (let step = 0; step < o.roadLength; step++) {
      terrain.set(hexKey(cur), 'road');
      const neigh = hexNeighbors(cur).filter(inBoard);
      if (neigh.length === 0) break;
      cur = rng.pick(neigh);
    }
  }

  // 山地: 平地からランダムに。
  for (const c of coords) {
    const k = hexKey(c);
    if (terrain.get(k) === 'plain' && rng.next() < o.mountainRatio) {
      terrain.set(k, 'mountain');
    }
  }

  // 池: 平地/山地からランダムに。連結性を壊す場合は取り消す。
  for (const c of coords) {
    const k = hexKey(c);
    const t = terrain.get(k);
    if ((t === 'plain' || t === 'mountain') && rng.next() < o.pondRatio) {
      terrain.set(k, 'pond');
      if (!isConnected(terrain)) terrain.set(k, t); // revert
    }
  }

  const cells: Cell[] = coords.map((coord) => ({ coord, terrain: terrain.get(hexKey(coord))! }));
  const cellByKey = new Map(cells.map((c) => [hexKey(c.coord), c]));

  // スポット: 平地セルから配置。
  const plainKeys = rng.shuffle(
    cells.filter((c) => c.terrain === 'plain').map((c) => hexKey(c.coord)),
  );
  const spotCount = Math.min(o.spotCount, Math.max(0, plainKeys.length - o.agentCount));
  const seriesCount = Math.max(1, Math.min(o.seriesCount, spotCount || 1));
  const spots: Spot[] = [];
  for (let i = 0; i < spotCount; i++) {
    const key = plainKeys[i];
    const cell = cellByKey.get(key)!;
    const spot: Spot = {
      id: i,
      coord: cell.coord,
      series: (i % seriesCount) + 1,
      maxInventory: rng.int(1, o.agentCount),
    };
    spots.push(spot);
    cell.spotId = i;
  }

  // エージェント初期位置: スポットの無い平地。
  const startCandidates = plainKeys.slice(spotCount);
  const agents: AgentConfig[] = [];
  for (let i = 0; i < o.agentCount; i++) {
    const key = startCandidates[i % startCandidates.length];
    const cell = cellByKey.get(key)!;
    agents.push({ id: i, start: cell.coord });
  }

  return {
    cells,
    spots,
    agents,
    days: o.days,
    stepsPerDay: o.stepsPerDay,
    maxFuel: o.maxFuel,
    congestionThreshold: o.congestionThreshold,
    jamThreshold: o.jamThreshold,
    teamCount: o.teamCount,
  };
}

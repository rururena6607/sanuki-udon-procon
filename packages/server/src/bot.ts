/**
 * 組み込みの簡易ボット。
 *
 * - 巡回車(patrol): 近くの未訪問スポットへ地形コスト最短で向かう貪欲。
 *   種類数を増やすため未獲得系列を優先。残ステップ・燃料を自前検証し無効回答を出さない。
 * - 補給車(supply): 近くの道路セルへ移動して待機（交通量を発生させる）。燃料無制限。
 *
 * 経路探索は「セルを出るときにそのセルの地形/道路状態に応じたステップ・燃料を消費する」
 * という engine の simulate モデルに一致させたダイクストラ。
 */
import {
  hexNeighbors,
  hexKey,
  ROAD_STEPS,
  TERRAIN_STEPS,
  TERRAIN_FUEL,
} from '@udon/engine';
import type {
  AgentAssignment,
  Command,
  DaySubmission,
  Hex,
  MatchConfig,
  RoadState,
  Spot,
  TerrainType,
} from '@udon/engine';
import type { DayStartInfo } from '@udon/engine';

export interface BotContext {
  config: MatchConfig;
  terrainByKey: Map<string, TerrainType>;
  spotByKey: Map<string, Spot>;
  passableKeys: Set<string>;
  hexByKey: Map<string, Hex>;
  roadKeys: string[];
}

/** マップ構成から探索用のインデックスを構築する（1試合で使い回す）。 */
export function makeBotContext(config: MatchConfig): BotContext {
  const terrainByKey = new Map<string, TerrainType>();
  const hexByKey = new Map<string, Hex>();
  const passableKeys = new Set<string>();
  const roadKeys: string[] = [];
  for (const cell of config.cells) {
    const k = hexKey(cell.coord);
    terrainByKey.set(k, cell.terrain);
    hexByKey.set(k, cell.coord);
    if (cell.terrain !== 'pond') passableKeys.add(k);
    if (cell.terrain === 'road') roadKeys.push(k);
  }
  const spotByKey = new Map<string, Spot>();
  for (const s of config.spots) spotByKey.set(hexKey(s.coord), s);
  return { config, terrainByKey, spotByKey, passableKeys, hexByKey, roadKeys };
}

/** セルを出るときの移動ステップ数。 */
function leaveSteps(
  terrain: TerrainType | undefined,
  roadState: RoadState | undefined,
): number {
  if (terrain === 'road') return ROAD_STEPS[roadState ?? 'smooth'];
  if (terrain === 'plain') return TERRAIN_STEPS.plain;
  if (terrain === 'mountain') return TERRAIN_STEPS.mountain;
  return Infinity;
}

/** セルを出るときの燃料消費（巡回車）。 */
function leaveFuel(terrain: TerrainType | undefined): number {
  if (terrain === 'plain') return TERRAIN_FUEL.plain;
  if (terrain === 'mountain') return TERRAIN_FUEL.mountain;
  if (terrain === 'road') return TERRAIN_FUEL.road;
  return Infinity;
}

interface DijkstraNode {
  cost: number;
  prev: string | null;
}

/**
 * start からの全到達コスト（=通過ステップ数）を求める。
 * ノードを出るコストは leaveStepsFn で与える（現在地の地形/道路依存）。
 */
function dijkstraAll(
  ctx: BotContext,
  startKey: string,
  roadStates: Record<string, RoadState>,
): Map<string, DijkstraNode> {
  const dist = new Map<string, DijkstraNode>();
  dist.set(startKey, { cost: 0, prev: null });
  const visited = new Set<string>();
  const pending = new Set<string>([startKey]);

  while (pending.size > 0) {
    // 最小コストの未確定ノードを線形探索（マップは小さいので十分）。
    let curKey: string | null = null;
    let curCost = Infinity;
    for (const k of pending) {
      const c = dist.get(k)!.cost;
      if (c < curCost) {
        curCost = c;
        curKey = k;
      }
    }
    if (curKey === null) break;
    pending.delete(curKey);
    if (visited.has(curKey)) continue;
    visited.add(curKey);

    const curHex = ctx.hexByKey.get(curKey)!;
    const stepOut = leaveSteps(ctx.terrainByKey.get(curKey), roadStates[curKey]);
    if (!isFinite(stepOut)) continue;
    for (const n of hexNeighbors(curHex)) {
      const nk = hexKey(n);
      if (!ctx.passableKeys.has(nk) || visited.has(nk)) continue;
      const nd = curCost + stepOut;
      const existing = dist.get(nk);
      if (!existing || nd < existing.cost) {
        dist.set(nk, { cost: nd, prev: curKey });
        pending.add(nk);
      }
    }
  }
  return dist;
}

/** dist マップから target までの経路（キー列, start含む）を復元。 */
function reconstruct(dist: Map<string, DijkstraNode>, targetKey: string): string[] | null {
  if (!dist.has(targetKey)) return null;
  const path: string[] = [];
  let cur: string | null = targetKey;
  while (cur !== null) {
    path.push(cur);
    cur = dist.get(cur)!.prev;
  }
  path.reverse();
  return path;
}

/** 経路(キー列)の総燃料消費（最後のセルを出る分は含まない）。 */
function pathFuel(ctx: BotContext, pathKeys: string[]): number {
  let sum = 0;
  for (let i = 0; i < pathKeys.length - 1; i++) {
    sum += leaveFuel(ctx.terrainByKey.get(pathKeys[i]));
  }
  return sum;
}

/** キー列を move コマンド列へ変換。 */
function keysToMoves(ctx: BotContext, pathKeys: string[]): Command[] {
  const cmds: Command[] = [];
  for (let i = 1; i < pathKeys.length; i++) {
    cmds.push({ type: 'move', to: ctx.hexByKey.get(pathKeys[i])! });
  }
  return cmds;
}

interface PatrolCandidate {
  spot: Spot;
  pathKeys: string[];
  cost: number;
  fuel: number;
  isNewSeries: boolean;
}

/** 1台の巡回車の行動を計画。 */
function planPatrol(
  ctx: BotContext,
  startKey: string,
  startFuel: number,
  stepsBudget: number,
  roadStates: Record<string, RoadState>,
  claimedSpots: Set<number>,
  collectedSeries: Set<number>,
): Command[] {
  const commands: Command[] = [];
  let posKey = startKey;
  let steps = stepsBudget;
  let fuel = startFuel;

  // 到達可能な未確保スポットへ順番に向かう。
  for (let guard = 0; guard < ctx.config.spots.length + 1; guard++) {
    if (steps <= 0 || fuel <= 0) break;
    const dist = dijkstraAll(ctx, posKey, roadStates);

    let best: PatrolCandidate | null = null;
    for (const spot of ctx.config.spots) {
      if (claimedSpots.has(spot.id)) continue;
      const sk = hexKey(spot.coord);
      const node = dist.get(sk);
      if (!node) continue;
      if (node.cost > steps) continue;
      const pathKeys = reconstruct(dist, sk);
      if (!pathKeys) continue;
      const need = pathFuel(ctx, pathKeys);
      if (need > fuel) continue;
      const isNewSeries = !collectedSeries.has(spot.series);
      const better =
        best === null ||
        // 未獲得系列を優先、その中でコスト最小。
        (isNewSeries && !best.isNewSeries) ||
        (isNewSeries === best.isNewSeries && node.cost < best.cost);
      if (better) {
        best = { spot, pathKeys, cost: node.cost, fuel: need, isNewSeries };
      }
    }
    if (!best) break;

    commands.push(...keysToMoves(ctx, best.pathKeys));
    steps -= best.cost;
    fuel -= best.fuel;
    posKey = hexKey(best.spot.coord);
    claimedSpots.add(best.spot.id);
    collectedSeries.add(best.spot.series);
  }
  return commands;
}

/** 1台の補給車の行動を計画（最寄りの道路へ行き待機）。 */
function planSupply(
  ctx: BotContext,
  startKey: string,
  stepsBudget: number,
  roadStates: Record<string, RoadState>,
): Command[] {
  if (ctx.roadKeys.length === 0) return [];
  const dist = dijkstraAll(ctx, startKey, roadStates);
  let bestKey: string | null = null;
  let bestCost = Infinity;
  for (const rk of ctx.roadKeys) {
    const node = dist.get(rk);
    if (!node) continue;
    if (node.cost <= stepsBudget && node.cost < bestCost) {
      bestCost = node.cost;
      bestKey = rk;
    }
  }
  if (bestKey === null) return []; // 届く道路が無ければその場で待機（engine が自動補完）。
  const pathKeys = reconstruct(dist, bestKey)!;
  const moves = keysToMoves(ctx, pathKeys);
  // 残りは道路上で待機して交通量を発生させる。
  const remaining = stepsBudget - bestCost;
  if (remaining > 0) moves.push({ type: 'wait', steps: remaining });
  return moves;
}

/** 1日分の全エージェント行動を計画して DaySubmission を返す。 */
export function planDay(ctx: BotContext, dayInfo: DayStartInfo): DaySubmission {
  const roadStates = dayInfo.roadStates;
  const stepsPerDay = ctx.config.stepsPerDay;
  const claimedSpots = new Set<number>();
  const collectedSeries = new Set<number>();
  const actions = dayInfo.agents.map((a) => {
    const startKey = hexKey(a.pos);
    if (a.type === 'patrol') {
      const fuel = a.fuel ?? ctx.config.maxFuel;
      return {
        agentId: a.agentId,
        commands: planPatrol(
          ctx,
          startKey,
          fuel,
          stepsPerDay,
          roadStates,
          claimedSpots,
          collectedSeries,
        ),
      };
    }
    return {
      agentId: a.agentId,
      commands: planSupply(ctx, startKey, stepsPerDay, roadStates),
    };
  });
  return { actions };
}

/** 既定のタイプ割当（約2割を補給車、残りを巡回車）。 */
export function defaultAssignments(config: MatchConfig): AgentAssignment[] {
  const n = config.agents.length;
  const supplyCount = Math.max(1, Math.round(n * 0.2));
  return config.agents.map((a, i) => ({
    agentId: a.id,
    type: i < supplyCount ? ('supply' as const) : ('patrol' as const),
  }));
}

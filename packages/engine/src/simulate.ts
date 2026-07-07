/**
 * 1日分のシミュレーション。
 *
 * モデル:
 *  - 各エージェントはコマンド列（move/wait）を持ち、日のステップ予算内で実行する。
 *  - 移動は「現在地の地形に割り当てられたステップ数」を消費してから隣接セルへ移る。
 *  - 燃料は巡回車のみ消費。消費量は移動時点の現在地の地形に依存。
 *  - 補給車と同一セルに1ステップ以上いる巡回車は、そのステップで燃料が最大まで補給される。
 *  - 巡回車がスポットへ到達すると（在庫があれば）その系列のうどんを1玉獲得（同日同スポットは初回のみ）。
 *  - 交通量集計のため、道路セルごとの全エージェント滞在ステップ数を合算する。
 */
import type {
  AgentDayResult,
  AgentType,
  Command,
  Hex,
  RoadState,
} from './types.js';
import { ROAD_STEPS, TERRAIN_FUEL, TERRAIN_STEPS } from './types.js';
import type { GameMap } from './map.js';
import { hexAdjacent, hexEquals, hexKey } from './hex.js';

export interface AgentRuntime {
  agentId: number;
  type: AgentType;
  startPos: Hex;
  /** 巡回車の開始燃料。補給車は無視。 */
  startFuel: number;
  commands: Command[];
}

export interface SimulateDayInput {
  map: GameMap;
  roadStates: Record<string, RoadState>;
  stepsPerDay: number;
  maxFuel: number;
  agents: AgentRuntime[];
  /** スポットID -> 現在在庫。この日開始時点の在庫。破壊的に更新される。 */
  inventory: Record<number, number>;
}

export interface SimulateDayOutput {
  agents: AgentDayResult[];
  /** cellKey -> 全エージェント滞在ステップ数の合計。 */
  stayStepsByCell: Record<string, number>;
  /** series -> この日チームが獲得した玉数。 */
  dayCollected: Record<number, number>;
}

/** 地形に応じた移動ステップ数。 */
function stepCost(map: GameMap, pos: Hex, roadStates: Record<string, RoadState>): number {
  const terrain = map.terrainAt(pos);
  if (terrain === 'road') {
    const state = roadStates[hexKey(pos)] ?? 'smooth';
    return ROAD_STEPS[state];
  }
  if (terrain === 'plain') return TERRAIN_STEPS.plain;
  if (terrain === 'mountain') return TERRAIN_STEPS.mountain;
  return Infinity; // pond / 未定義
}

/** 地形に応じた燃料消費量（巡回車）。 */
function fuelCost(map: GameMap, pos: Hex): number {
  const terrain = map.terrainAt(pos);
  if (terrain === 'plain') return TERRAIN_FUEL.plain;
  if (terrain === 'mountain') return TERRAIN_FUEL.mountain;
  if (terrain === 'road') return TERRAIN_FUEL.road;
  return Infinity;
}

interface SingleAgentResult {
  result: AgentDayResult;
  /** cellKey -> このエージェントが滞在したステップ数。 */
  stay: Map<string, number>;
}

/**
 * 1エージェントを step 単位で実行する。
 * supplyPresence: 補給車の占有情報 (cellKey -> 滞在ステップ集合)。巡回車の燃料補給判定に使う。
 */
function simulateAgent(
  input: SimulateDayInput,
  agent: AgentRuntime,
  supplyPresence: Map<string, Set<number>>,
  onCollect: (series: number) => void,
): SingleAgentResult {
  const { map, roadStates, stepsPerDay, maxFuel, inventory } = input;
  const isPatrol = agent.type === 'patrol';

  const path: Hex[] = new Array(stepsPerDay);
  const stay = new Map<string, number>();
  const collected: Record<number, number> = {};
  const visitedSpots = new Set<number>();

  let pos = agent.startPos;
  let fuel = isPatrol ? agent.startFuel : 0;
  let t = 0;
  let invalid = false;
  let invalidReason: string | undefined;

  const occupy = (cell: Hex, from: number, to: number) => {
    const key = hexKey(cell);
    for (let s = from; s < to && s < stepsPerDay; s++) {
      path[s] = cell;
      stay.set(key, (stay.get(key) ?? 0) + 1);
      // 補給: 補給車と同一セルにいるステップで巡回車の燃料を満タンに。
      if (isPatrol && supplyPresence.get(key)?.has(s)) {
        fuel = maxFuel;
      }
    }
  };

  const tryCollect = (cell: Hex) => {
    if (!isPatrol) return;
    const spot = map.spotAt(cell);
    if (!spot) return;
    if (visitedSpots.has(spot.id)) return; // 同日同スポットは初回のみ
    visitedSpots.add(spot.id);
    const inv = inventory[spot.id] ?? 0;
    if (inv <= 0) return; // 在庫0
    inventory[spot.id] = inv - 1;
    collected[spot.series] = (collected[spot.series] ?? 0) + 1;
    onCollect(spot.series);
  };

  for (const cmd of agent.commands) {
    if (invalid) break;

    if (cmd.type === 'wait') {
      const n = Math.max(0, Math.floor(cmd.steps));
      const end = Math.min(t + n, stepsPerDay);
      occupy(pos, t, end);
      t = end;
      if (t >= stepsPerDay) break;
      continue;
    }

    // move
    const key = hexKey(pos);
    // 現在ステップで補給車が同席していれば先に補給（燃料判定のため）。
    if (isPatrol && supplyPresence.get(key)?.has(t)) fuel = maxFuel;

    if (!hexAdjacent(pos, cmd.to) || !map.passable(cmd.to)) {
      invalid = true;
      invalidReason = `隣接していない/進入不可のセルへの移動 (${key} -> ${hexKey(cmd.to)})`;
      break;
    }
    const cost = stepCost(map, pos, roadStates);
    if (t + cost > stepsPerDay) {
      invalid = true;
      invalidReason = `残りステップ不足 (必要${cost}, 残り${stepsPerDay - t})`;
      break;
    }
    const fcost = fuelCost(map, pos);
    if (isPatrol && fuel < fcost) {
      invalid = true;
      invalidReason = `燃料不足 (必要${fcost}, 保有${fuel})`;
      break;
    }
    // 現在地を cost ステップ占有（この間の補給も反映）。
    occupy(pos, t, t + cost);
    if (isPatrol) fuel -= fcost;
    t += cost;
    pos = cmd.to;
    tryCollect(pos);
    if (t >= stepsPerDay) break;
  }

  // 残りステップは現在地で待機。
  if (t < stepsPerDay) occupy(pos, t, stepsPerDay);

  const result: AgentDayResult = {
    agentId: agent.agentId,
    type: agent.type,
    path,
    endPos: pos,
    endFuel: isPatrol ? fuel : undefined,
    collected,
    invalid,
    invalidReason,
  };
  return { result, stay };
}

export function simulateDay(input: SimulateDayInput): SimulateDayOutput {
  const supplies = input.agents.filter((a) => a.type === 'supply');
  const patrols = input.agents.filter((a) => a.type === 'patrol');

  const stayStepsByCell: Record<string, number> = {};
  const addStay = (stay: Map<string, number>) => {
    for (const [k, v] of stay) stayStepsByCell[k] = (stayStepsByCell[k] ?? 0) + v;
  };

  // 1) 補給車を先に実行（燃料非依存）。占有情報を構築。
  const supplyPresence = new Map<string, Set<number>>();
  const noPresence = new Map<string, Set<number>>();
  const results: AgentDayResult[] = [];

  for (const a of supplies) {
    const { result, stay } = simulateAgent(input, a, noPresence, () => {});
    results.push(result);
    addStay(stay);
    // path[s] のセルに step s で補給車がいる、と記録。
    for (let s = 0; s < result.path.length; s++) {
      const cell = result.path[s];
      if (!cell) continue;
      const key = hexKey(cell);
      let set = supplyPresence.get(key);
      if (!set) supplyPresence.set(key, (set = new Set()));
      set.add(s);
    }
  }

  // 2) 巡回車を実行（補給を参照）。
  const dayCollected: Record<number, number> = {};
  for (const a of patrols) {
    const { result, stay } = simulateAgent(input, a, supplyPresence, (series) => {
      dayCollected[series] = (dayCollected[series] ?? 0) + 1;
    });
    results.push(result);
    addStay(stay);
  }

  // agentId 順に整列。
  results.sort((x, y) => x.agentId - y.agentId);
  return { agents: results, stayStepsByCell, dayCollected };
}

/** 2つの位置が同一か（テスト等の補助）。 */
export function samePos(a: Hex, b: Hex): boolean {
  return hexEquals(a, b);
}

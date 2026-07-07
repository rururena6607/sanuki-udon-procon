/**
 * 意思決定ロジック。
 *
 * 戦略概要:
 *  - 巡回車(patrol): 未回収スポットを貪欲に巡り、まず「種類数(distinct series)」を最大化、
 *    次に玉数を最大化する。優先度は
 *      1) 試合を通じて未獲得の系列 (typeCount を増やす)
 *      2) 当日まだ獲得していない系列 (typeCountCumulative を増やす)
 *      3) その他（在庫のあるスポット。玉数を稼ぐ）
 *    同一優先度では「地形ステップ数が近い」スポットを優先。残ステップ・残燃料の範囲で
 *    複数スポットを連続的に回る。経路途中で入るスポットも engine 側で回収されるため活用する。
 *  - 補給車(supply): 当日の各巡回車の計画を先に立て、終了燃料が最も少ない巡回車の
 *    「終了位置」へ向かって駐機する。巡回車は終了位置で残ステップを待機するため、そこに
 *    補給車が居れば燃料が満タンまで補給され、翌日を満タンで開始できる（燃料切れ停止を防ぐ）。
 *
 * 燃料は日跨ぎで持ち越し（engine は日次補充しない）。巡回車の各手は必ず
 * 残燃料・残ステップの範囲内でのみ計画するので、無効回答は発生しない。
 */
import type {
  AgentDayAction,
  Command,
  DayStartInfo,
  Hex,
  MatchConfig,
  RoadState,
} from '@udon/engine';
import { GameMap, hexEquals, hexKey } from '@udon/engine';
import {
  affordablePrefix,
  cellsToMoves,
  dijkstra,
  pathCost,
  reconstructCells,
} from './pathfind.js';

/** 試合を通じて保持する状態（brain の記憶）。 */
export interface BrainState {
  /** 試合を通じて既に獲得した系列。 */
  collectedSeries: Set<number>;
}

export function createBrainState(): BrainState {
  return { collectedSeries: new Set<number>() };
}

interface PatrolPlan {
  agentId: number;
  commands: Command[];
  endPos: Hex;
  endFuel: number;
}

/** 1台の巡回車の1日の行動を貪欲に計画する。 */
function planPatrol(
  map: GameMap,
  roadStates: Record<string, RoadState>,
  startPos: Hex,
  startFuel: number,
  stepsPerDay: number,
  inventory: Record<number, number>, // 破壊的に消費（複数巡回車で共有）
  collectedMatch: Set<number>,
  collectedToday: Set<number>,
): PatrolPlan & { agentId: -1 } {
  const commands: Command[] = [];
  let pos = startPos;
  let fuel = startFuel;
  let budget = stepsPerDay;
  const visitedToday = new Set<number>(); // engine: 同日同スポットは初回のみ回収

  // 経路上のセルでスポットを回収した扱いにするヘルパ。
  const consumeSpotsAlong = (cells: Hex[]) => {
    for (let i = 1; i < cells.length; i++) {
      const spot = map.spotAt(cells[i]);
      if (!spot) continue;
      if (visitedToday.has(spot.id)) continue;
      if ((inventory[spot.id] ?? 0) <= 0) continue;
      visitedToday.add(spot.id);
      inventory[spot.id] -= 1;
      collectedMatch.add(spot.series);
      collectedToday.add(spot.series);
    }
  };

  // 貪欲ループ: 到達可能で最も価値の高いスポットへ向かう。
  for (let guard = 0; guard < 1000; guard++) {
    const dj = dijkstra(map, roadStates, pos);
    let best: { cells: Hex[]; steps: number; fuel: number; score: number } | null = null;

    for (const spot of map.spots) {
      if (visitedToday.has(spot.id)) continue;
      if ((inventory[spot.id] ?? 0) <= 0) continue;
      const key = hexKey(spot.coord);
      const steps = dj.dist.get(key);
      // steps<=0 は「現在地のスポット」。engine は移動で到達しないと回収しないため除外
      // （でないと 0 コストで自セルを選び続けて前進しなくなる）。
      if (steps === undefined || steps <= 0 || steps > budget) continue;
      const cells = reconstructCells(dj, pos, spot.coord);
      if (!cells) continue;
      const cost = pathCost(map, roadStates, cells);
      if (cost.steps > budget || cost.fuel > fuel) continue;

      const tier = !collectedMatch.has(spot.series)
        ? 2 // 未獲得系列: 種類数を増やす（最優先）
        : !collectedToday.has(spot.series)
          ? 1 // 当日未獲得系列
          : 0; // 玉数稼ぎ
      // 高 tier 優先、同 tier ではステップ数が小さいほど良い。
      const score = tier * 1_000_000 - cost.steps;
      if (!best || score > best.score) {
        best = { cells, steps: cost.steps, fuel: cost.fuel, score };
      }
    }

    if (!best) break;
    commands.push(...cellsToMoves(best.cells));
    budget -= best.steps;
    fuel -= best.fuel;
    consumeSpotsAlong(best.cells);
    pos = best.cells[best.cells.length - 1];
  }

  return { agentId: -1, commands, endPos: pos, endFuel: fuel };
}

/** 補給車の行動を計画する: target セルへ向かって駐機（届かなければ行けるところまで）。 */
function planSupply(
  map: GameMap,
  roadStates: Record<string, RoadState>,
  startPos: Hex,
  stepsPerDay: number,
  target: Hex,
): Command[] {
  if (hexEquals(startPos, target)) return []; // 既に到着（残りは自動待機）
  const dj = dijkstra(map, roadStates, startPos);
  const cells = reconstructCells(dj, startPos, target);
  if (!cells || cells.length <= 1) return [];
  const affordable = affordablePrefix(map, roadStates, cells, stepsPerDay);
  return cellsToMoves(affordable);
}

/**
 * 1日分の全エージェントの行動を決定する。
 * DayStartInfo（当日の道路状態・各エージェント位置&燃料・在庫）と MatchConfig から
 * AgentDayAction[]（= DaySubmission.actions）を返す。
 */
export function decideDay(
  info: DayStartInfo,
  config: MatchConfig,
  state: BrainState,
): AgentDayAction[] {
  const map = new GameMap(config.cells, config.spots);
  const roadStates = info.roadStates;
  const stepsPerDay = config.stepsPerDay;

  // 在庫のローカルコピー（複数巡回車で共有消費）。
  const inventory: Record<number, number> = { ...info.inventory };
  const collectedToday = new Set<number>();

  const patrols = info.agents.filter((a) => a.type === 'patrol');
  const supplies = info.agents.filter((a) => a.type === 'supply');

  const actions: AgentDayAction[] = [];
  const patrolPlans: PatrolPlan[] = [];

  // 巡回車を（agentId 昇順で）先に計画。engine の実行順に合わせ在庫を順次消費。
  for (const a of [...patrols].sort((x, y) => x.agentId - y.agentId)) {
    const plan = planPatrol(
      map,
      roadStates,
      a.pos,
      a.fuel ?? config.maxFuel,
      stepsPerDay,
      inventory,
      state.collectedSeries,
      collectedToday,
    );
    patrolPlans.push({ ...plan, agentId: a.agentId });
    actions.push({ agentId: a.agentId, commands: plan.commands });
  }

  // 補給車: 終了燃料が少ない巡回車の終了位置へ。各補給車を別々の巡回車へ割当。
  const needy = [...patrolPlans].sort((x, y) => x.endFuel - y.endFuel);
  supplies.sort((x, y) => x.agentId - y.agentId);
  supplies.forEach((s, i) => {
    let commands: Command[] = [];
    if (needy.length > 0) {
      const target = needy[Math.min(i, needy.length - 1)].endPos;
      commands = planSupply(map, roadStates, s.pos, stepsPerDay, target);
    }
    actions.push({ agentId: s.agentId, commands });
  });

  // 当日獲得した系列を記憶へ反映（collectedMatch は planPatrol 内で更新済み）。
  actions.sort((x, y) => x.agentId - y.agentId);
  return actions;
}

/** タイプ割当を決める: 補給車1〜2台、残りを巡回車（最低1台の巡回車を確保）。 */
export function decideAssignments(
  agents: { id: number }[],
): { agentId: number; type: 'patrol' | 'supply' }[] {
  const ids = agents.map((a) => a.id).sort((a, b) => a - b);
  const n = ids.length;
  const supplyCount = n <= 4 ? 1 : 2;
  const patrolCount = Math.max(1, n - supplyCount);
  return ids.map((id, idx) => ({
    agentId: id,
    type: (idx < patrolCount ? 'patrol' : 'supply') as 'patrol' | 'supply',
  }));
}

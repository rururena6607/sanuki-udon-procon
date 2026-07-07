/**
 * 開発用フィクスチャ生成スクリプト。
 *
 * `@udon/engine` の generateMap + Match を用い、複数チームを簡単な貪欲ボットで
 * 1試合回して CONTRACT §4 の `MatchReplay` を組み立て、`public/replay.json` に書き出す。
 *
 * 実行:  npx tsx apps/visualizer/scripts/gen-replay.ts
 *
 * このフィクスチャは後でサーバーの本物のリプレイに差し替えられる前提。
 * 形式さえ CONTRACT §4 に合っていればよい。
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  generateMap,
  Match,
  rankTeams,
  hexKey,
  hexNeighbors,
  ROAD_STEPS,
  TERRAIN_STEPS,
  TERRAIN_FUEL,
} from '@udon/engine';
import type {
  AgentAssignment,
  AgentDayAction,
  Command,
  DayResult,
  DayStartInfo,
  Hex,
  MatchConfig,
  RoadState,
  TeamScore,
} from '@udon/engine';

// CONTRACT §4 のリプレイ形式（src/types.ts の MatchReplay と一致）。
interface MatchReplay {
  config: MatchConfig;
  teams: string[];
  assignments: Record<string, AgentAssignment[]>;
  days: Array<{
    day: number;
    roadStates: Record<string, RoadState>;
    results: Record<string, DayResult>;
    inventoryStart: Record<string, Record<number, number>>;
  }>;
  scores: TeamScore[];
  ranking: Array<{ rank: number; teamId: string }>;
}

// --- 地形コスト（engine の simulate と同じ規則） ------------------------------

function stepCost(config: MatchConfig, terrainByKey: Map<string, string>, pos: Hex, road: Record<string, RoadState>): number {
  const terrain = terrainByKey.get(hexKey(pos));
  if (terrain === 'road') return ROAD_STEPS[road[hexKey(pos)] ?? 'smooth'];
  if (terrain === 'plain') return TERRAIN_STEPS.plain;
  if (terrain === 'mountain') return TERRAIN_STEPS.mountain;
  return Infinity;
}

function fuelCost(terrainByKey: Map<string, string>, pos: Hex): number {
  const terrain = terrainByKey.get(hexKey(pos));
  if (terrain === 'plain') return TERRAIN_FUEL.plain;
  if (terrain === 'mountain') return TERRAIN_FUEL.mountain;
  if (terrain === 'road') return TERRAIN_FUEL.road;
  return Infinity;
}

// --- ダイクストラ（移動コスト = 出発セルの地形ステップ数） --------------------

interface DijkstraResult {
  dist: Map<string, number>;
  prev: Map<string, string>;
}

function dijkstra(
  start: Hex,
  passable: Set<string>,
  cost: (from: Hex) => number,
): DijkstraResult {
  const dist = new Map<string, number>();
  const prev = new Map<string, string>();
  const startK = hexKey(start);
  dist.set(startK, 0);
  // 小規模グリッドなので単純な線形探索の優先度キューで十分。
  const visited = new Set<string>();
  while (true) {
    let uK: string | undefined;
    let best = Infinity;
    for (const [k, d] of dist) {
      if (!visited.has(k) && d < best) {
        best = d;
        uK = k;
      }
    }
    if (uK === undefined) break;
    visited.add(uK);
    const [q, r] = uK.split(',').map(Number);
    const u: Hex = { q, r };
    const c = cost(u);
    if (!isFinite(c)) continue;
    for (const n of hexNeighbors(u)) {
      const nK = hexKey(n);
      if (!passable.has(nK)) continue;
      const nd = best + c;
      if (nd < (dist.get(nK) ?? Infinity)) {
        dist.set(nK, nd);
        prev.set(nK, uK);
      }
    }
  }
  return { dist, prev };
}

function reconstruct(prev: Map<string, string>, startK: string, goalK: string): Hex[] {
  const path: Hex[] = [];
  let cur = goalK;
  while (cur !== startK) {
    const [q, r] = cur.split(',').map(Number);
    path.push({ q, r });
    const p = prev.get(cur);
    if (p === undefined) return []; // 到達不能
    cur = p;
  }
  path.reverse();
  return path; // start は含まない、goal を含む
}

// --- 貪欲ボット --------------------------------------------------------------

function main(): void {
  const config = generateMap({
    seed: 7,
    radius: 4,
    agentCount: 4,
    spotCount: 8,
    seriesCount: 4,
    days: 4,
    stepsPerDay: 30,
    maxFuel: 22,
    congestionThreshold: 5,
    jamThreshold: 12,
    teamCount: 3,
    mountainRatio: 0.16,
    pondRatio: 0.07,
    roadSeeds: 4,
    roadLength: 12,
  });

  const terrainByKey = new Map<string, string>();
  const passable = new Set<string>();
  for (const c of config.cells) {
    terrainByKey.set(hexKey(c.coord), c.terrain);
    if (c.terrain !== 'pond') passable.add(hexKey(c.coord));
  }

  const teamIds = ['さぬき', 'こんぴら', 'いりこ'];
  // 各チーム: 3 巡回車 + 1 補給車。
  const assignments: Record<string, AgentAssignment[]> = {};
  for (const t of teamIds) {
    assignments[t] = config.agents.map((a, i) => ({
      agentId: a.id,
      type: i === config.agents.length - 1 ? 'supply' : 'patrol',
    }));
  }

  const matches = new Map<string, Match>();
  for (const t of teamIds) matches.set(t, new Match(config, assignments[t], t));

  const replayDays: MatchReplay['days'] = [];

  for (let day = 1; day <= config.days; day++) {
    const dayResults: Record<string, DayResult> = {};
    const inventoryStart: Record<string, Record<number, number>> = {};
    let commonRoad: Record<string, RoadState> = {};

    // 全チームが当日を提出。
    for (const t of teamIds) {
      const match = matches.get(t)!;
      const info = match.getDayStartInfo();
      commonRoad = info.roadStates; // 交通量集計後は全チーム共通になる。
      inventoryStart[t] = { ...info.inventory };

      const submission = decideDay(config, terrainByKey, passable, info);
      const t0 = Date.now();
      const result = match.submitDay(submission, Math.max(1, Date.now() - t0 + rndMs(t, day)));
      dayResults[t] = result;
    }

    // 翌々日の交通量に向け、他チームの滞在ステップを注入。
    for (const t of teamIds) {
      const others: Record<string, number> = {};
      for (const o of teamIds) {
        if (o === t) continue;
        for (const [k, v] of Object.entries(dayResults[o].stayStepsByCell)) {
          others[k] = (others[k] ?? 0) + v;
        }
      }
      matches.get(t)!.setExternalStay(day, others);
    }

    replayDays.push({ day, roadStates: commonRoad, results: dayResults, inventoryStart });
  }

  const scores: TeamScore[] = teamIds.map((t) => matches.get(t)!.getScore());
  const ranking = rankTeams(scores).map((r) => ({ rank: r.rank, teamId: r.score.teamId }));

  const replay: MatchReplay = {
    config,
    teams: teamIds,
    assignments,
    days: replayDays,
    scores,
    ranking,
  };

  // 検証: 無効回答が無いこと。
  let invalidCount = 0;
  for (const d of replayDays) {
    for (const t of teamIds) {
      for (const a of d.results[t].agents) {
        if (a.invalid) {
          invalidCount++;
          console.warn(`⚠ 無効: day${d.day} ${t} agent${a.agentId}: ${a.invalidReason}`);
        }
      }
    }
  }

  const here = dirname(fileURLToPath(import.meta.url));
  const outDir = resolve(here, '..', 'public');
  mkdirSync(outDir, { recursive: true });
  const outPath = resolve(outDir, 'replay.json');
  writeFileSync(outPath, JSON.stringify(replay), 'utf8');

  const totalBalls = scores.reduce((s, x) => s + x.totalBalls, 0);
  console.log(`✅ replay.json 生成: ${outPath}`);
  console.log(
    `   チーム=${teamIds.length} 日数=${config.days} セル=${config.cells.length} スポット=${config.spots.length} 系列=${new Set(config.spots.map((s) => s.series)).size}`,
  );
  console.log(`   総獲得玉数=${totalBalls} 無効回答=${invalidCount}`);
  for (const r of ranking) {
    const sc = scores.find((s) => s.teamId === r.teamId)!;
    console.log(`   #${r.rank} ${r.teamId}  種類数=${sc.typeCount} 累計=${sc.typeCountCumulative} 玉=${sc.totalBalls}`);
  }
  if (invalidCount > 0) process.exitCode = 1;
}

/** チーム/日ごとに少しだけ回答時間を散らす（順位の tie-break を見せるため）。 */
function rndMs(team: string, day: number): number {
  let h = 0;
  for (const ch of team + day) h = (h * 31 + ch.charCodeAt(0)) % 97;
  return h;
}

/** 1日分の全エージェント行動を貪欲に決定する。 */
function decideDay(
  config: MatchConfig,
  terrainByKey: Map<string, string>,
  passable: Set<string>,
  info: DayStartInfo,
): { actions: AgentDayAction[] } {
  const road = info.roadStates;
  const cost = (from: Hex) => stepCost(config, terrainByKey, from, road);

  // スポット参照。
  const spotByKey = new Map<string, { id: number; coord: Hex; series: number }>();
  for (const s of config.spots) spotByKey.set(hexKey(s.coord), s);

  // この日のローカル在庫（順次割当で二重取りを避ける）。
  const inventory: Record<number, number> = { ...info.inventory };

  const actions: AgentDayAction[] = [];
  const collectedSeries = new Set<number>();

  for (const ag of info.agents) {
    const commands: Command[] = [];
    let pos = ag.pos;
    let steps = config.stepsPerDay;
    let fuel = ag.fuel ?? Infinity; // 補給車は燃料無視。

    if (ag.type === 'patrol') {
      // 到達可能で在庫のあるスポットを、新系列優先・近い順に貪欲取得。
      while (true) {
        const { prev, dist } = dijkstra(pos, passable, cost);
        let best:
          | { key: string; path: Hex[]; steps: number; fuel: number; series: number; isNew: boolean }
          | null = null;
        for (const s of config.spots) {
          if ((inventory[s.id] ?? 0) <= 0) continue;
          const goalK = hexKey(s.coord);
          const d = dist.get(goalK);
          if (d === undefined || !isFinite(d)) continue;
          const path = reconstruct(prev, hexKey(pos), goalK);
          if (path.length === 0) continue;
          // 実移動燃料 = 出発セル群の燃料コスト合計。
          let f = 0;
          let cur = pos;
          for (const nx of path) {
            f += fuelCost(terrainByKey, cur);
            cur = nx;
          }
          if (d > steps || f > fuel) continue;
          const isNew = !collectedSeries.has(s.series);
          // 優先順位: (1) 新系列 (2) 近い（ステップ小）。
          const better =
            best === null ||
            (isNew && !best.isNew) ||
            (isNew === best.isNew && d < best.steps);
          if (better) best = { key: goalK, path, steps: d, fuel: f, series: s.series, isNew };
        }
        if (!best) break;
        for (const nx of best.path) commands.push({ type: 'move', to: nx });
        pos = { q: Number(best.key.split(',')[0]), r: Number(best.key.split(',')[1]) };
        steps -= best.steps;
        fuel -= best.fuel;
        const spot = spotByKey.get(best.key)!;
        inventory[spot.id] = (inventory[spot.id] ?? 0) - 1;
        collectedSeries.add(spot.series);
      }
    } else {
      // 補給車: 最寄りのスポット群の中心付近へ寄る（巡回車と合流しやすい位置）。
      const { prev, dist } = dijkstra(pos, passable, cost);
      let target: string | null = null;
      let bestD = Infinity;
      for (const s of config.spots) {
        const d = dist.get(hexKey(s.coord));
        if (d !== undefined && isFinite(d) && d < bestD && d <= config.stepsPerDay) {
          bestD = d;
          target = hexKey(s.coord);
        }
      }
      if (target) {
        const path = reconstruct(prev, hexKey(pos), target);
        let used = 0;
        let cur = pos;
        for (const nx of path) {
          const c = cost(cur);
          if (used + c > config.stepsPerDay) break;
          commands.push({ type: 'move', to: nx });
          used += c;
          cur = nx;
        }
      }
    }

    actions.push({ agentId: ag.agentId, commands });
  }

  return { actions };
}

main();

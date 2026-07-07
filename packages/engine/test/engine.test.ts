import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GameMap,
  Match,
  compareTeams,
  computeRoadStates,
  generateMap,
  hexAdjacent,
  hexNeighbors,
  simulateDay,
  stateForTraffic,
  type AgentRuntime,
  type Cell,
  type Spot,
  type TeamScore,
} from '../src/index.js';

// --- 六角座標 -------------------------------------------------------------

test('hexNeighbors は6近傍を返す', () => {
  assert.equal(hexNeighbors({ q: 0, r: 0 }).length, 6);
});

test('hexAdjacent', () => {
  assert.ok(hexAdjacent({ q: 0, r: 0 }, { q: 1, r: 0 }));
  assert.ok(hexAdjacent({ q: 0, r: 0 }, { q: 0, r: 1 }));
  assert.ok(!hexAdjacent({ q: 0, r: 0 }, { q: 2, r: 0 }));
  assert.ok(!hexAdjacent({ q: 0, r: 0 }, { q: 0, r: 0 }));
});

// --- テスト用マップ -------------------------------------------------------

function lineMap(): GameMap {
  // (0,0) plain, (1,0) plain, (2,0) plain[spot s1 inv1], (3,0) mountain, (4,0) road
  const cells: Cell[] = [
    { coord: { q: 0, r: 0 }, terrain: 'plain' },
    { coord: { q: 1, r: 0 }, terrain: 'plain' },
    { coord: { q: 2, r: 0 }, terrain: 'plain', spotId: 0 },
    { coord: { q: 3, r: 0 }, terrain: 'mountain' },
    { coord: { q: 4, r: 0 }, terrain: 'road' },
    { coord: { q: 5, r: 0 }, terrain: 'pond' },
  ];
  const spots: Spot[] = [{ id: 0, coord: { q: 2, r: 0 }, series: 1, maxInventory: 1 }];
  return new GameMap(cells, spots);
}

// --- 移動・燃料・収集 -----------------------------------------------------

test('巡回車の移動: ステップ数・燃料・うどん収集', () => {
  const map = lineMap();
  const agent: AgentRuntime = {
    agentId: 0,
    type: 'patrol',
    startPos: { q: 0, r: 0 },
    startFuel: 10,
    commands: [
      { type: 'move', to: { q: 1, r: 0 } },
      { type: 'move', to: { q: 2, r: 0 } },
    ],
  };
  const inventory: Record<number, number> = { 0: 1 };
  const out = simulateDay({
    map,
    roadStates: {},
    stepsPerDay: 10,
    maxFuel: 10,
    agents: [agent],
    inventory,
  });
  const r = out.agents[0];
  assert.equal(r.invalid, false);
  assert.deepEqual(r.endPos, { q: 2, r: 0 });
  assert.equal(r.endFuel, 8); // 平地2回移動 = 燃料2消費
  assert.deepEqual(r.collected, { 1: 1 });
  assert.equal(inventory[0], 0); // 在庫が減る
  // path: [0,2) が (0,0), [2,4) が (1,0), 以降 (2,0)
  assert.deepEqual(r.path[0], { q: 0, r: 0 });
  assert.deepEqual(r.path[2], { q: 1, r: 0 });
  assert.deepEqual(r.path[4], { q: 2, r: 0 });
  assert.deepEqual(r.path[9], { q: 2, r: 0 });
});

test('同日同スポットは初回のみ収集', () => {
  const map = lineMap();
  const inventory: Record<number, number> = { 0: 5 };
  const agent: AgentRuntime = {
    agentId: 0,
    type: 'patrol',
    startPos: { q: 2, r: 0 }, // スポット上スタート（テスト用）
    startFuel: 10,
    commands: [
      { type: 'move', to: { q: 1, r: 0 } },
      { type: 'move', to: { q: 2, r: 0 } }, // 再訪
    ],
  };
  const out = simulateDay({ map, roadStates: {}, stepsPerDay: 20, maxFuel: 10, agents: [agent], inventory });
  // スタート地点では収集しない（到達イベントのみ）。再訪も初回のみ = 1回。
  assert.equal(out.agents[0].collected[1] ?? 0, 1);
});

test('在庫は複数巡回車で共有され0になると獲得不可', () => {
  const map = lineMap();
  const inventory: Record<number, number> = { 0: 1 };
  const mk = (id: number): AgentRuntime => ({
    agentId: id,
    type: 'patrol',
    startPos: { q: 1, r: 0 },
    startFuel: 10,
    commands: [{ type: 'move', to: { q: 2, r: 0 } }],
  });
  const out = simulateDay({ map, roadStates: {}, stepsPerDay: 10, maxFuel: 10, agents: [mk(0), mk(1)], inventory });
  const total = out.agents.reduce((s, a) => s + (a.collected[1] ?? 0), 0);
  assert.equal(total, 1); // 在庫1なので合計1玉のみ
});

test('隣接しないセルへの移動は無効', () => {
  const map = lineMap();
  const agent: AgentRuntime = {
    agentId: 0,
    type: 'patrol',
    startPos: { q: 0, r: 0 },
    startFuel: 10,
    commands: [{ type: 'move', to: { q: 2, r: 0 } }],
  };
  const out = simulateDay({ map, roadStates: {}, stepsPerDay: 10, maxFuel: 10, agents: [agent], inventory: {} });
  assert.equal(out.agents[0].invalid, true);
  assert.deepEqual(out.agents[0].endPos, { q: 0, r: 0 });
});

test('池への移動は無効', () => {
  const map = lineMap();
  const agent: AgentRuntime = {
    agentId: 0,
    type: 'patrol',
    startPos: { q: 4, r: 0 },
    startFuel: 10,
    commands: [{ type: 'move', to: { q: 5, r: 0 } }],
  };
  const out = simulateDay({ map, roadStates: { '4,0': 'smooth' }, stepsPerDay: 10, maxFuel: 10, agents: [agent], inventory: {} });
  assert.equal(out.agents[0].invalid, true);
});

test('燃料不足の移動は無効', () => {
  const map = lineMap();
  const agent: AgentRuntime = {
    agentId: 0,
    type: 'patrol',
    startPos: { q: 0, r: 0 },
    startFuel: 0,
    commands: [{ type: 'move', to: { q: 1, r: 0 } }],
  };
  const out = simulateDay({ map, roadStates: {}, stepsPerDay: 10, maxFuel: 5, agents: [agent], inventory: {} });
  assert.equal(out.agents[0].invalid, true);
});

test('補給車と同席で燃料が満タンに補給される', () => {
  const map = lineMap();
  const patrol: AgentRuntime = {
    agentId: 0,
    type: 'patrol',
    startPos: { q: 0, r: 0 },
    startFuel: 1, // 1回移動で0になる
    commands: [
      { type: 'move', to: { q: 1, r: 0 } }, // fuel 1->0, (1,0)で補給されるはず
      { type: 'move', to: { q: 2, r: 0 } }, // 補給後なので実行可能
    ],
  };
  const supply: AgentRuntime = {
    agentId: 1,
    type: 'supply',
    startPos: { q: 1, r: 0 },
    startFuel: 0,
    commands: [{ type: 'wait', steps: 20 }], // (1,0)に居続ける
  };
  const inventory: Record<number, number> = { 0: 1 };
  const out = simulateDay({ map, roadStates: {}, stepsPerDay: 20, maxFuel: 5, agents: [patrol, supply], inventory });
  const p = out.agents.find((a) => a.agentId === 0)!;
  assert.equal(p.invalid, false);
  assert.deepEqual(p.endPos, { q: 2, r: 0 });
  assert.equal(p.endFuel, 4); // 補給で5になり、(1,0)平地移動で1消費 -> 4
});

test('補給が無ければ同じ計画は途中で無効', () => {
  const map = lineMap();
  const patrol: AgentRuntime = {
    agentId: 0,
    type: 'patrol',
    startPos: { q: 0, r: 0 },
    startFuel: 1,
    commands: [
      { type: 'move', to: { q: 1, r: 0 } },
      { type: 'move', to: { q: 2, r: 0 } },
    ],
  };
  const out = simulateDay({ map, roadStates: {}, stepsPerDay: 20, maxFuel: 5, agents: [patrol], inventory: { 0: 1 } });
  assert.equal(out.agents[0].invalid, true);
  assert.deepEqual(out.agents[0].endPos, { q: 1, r: 0 }); // 1歩目だけ成功
});

// --- 交通量 ---------------------------------------------------------------

test('stateForTraffic の閾値判定', () => {
  const t = { congestionThreshold: 6, jamThreshold: 14, teamCount: 1 };
  assert.equal(stateForTraffic(0, t), 'smooth');
  assert.equal(stateForTraffic(5.9, t), 'smooth');
  assert.equal(stateForTraffic(6, t), 'congested');
  assert.equal(stateForTraffic(13.9, t), 'congested');
  assert.equal(stateForTraffic(14, t), 'jam');
});

test('computeRoadStates は道路セルのみ対象・チーム数で割る', () => {
  const map = lineMap();
  const states = computeRoadStates(map, { '4,0': 12 }, { congestionThreshold: 6, jamThreshold: 14, teamCount: 2 });
  assert.equal(states['4,0'], 'congested'); // 12/2 = 6 -> congested
  assert.equal(states['0,0'], undefined); // 平地は対象外
});

// --- Match 統合 -----------------------------------------------------------

test('Match: 1日目は全道路順調、在庫補充、状態遷移', () => {
  const config = generateMap({ seed: 42, radius: 4, agentCount: 4, days: 3, stepsPerDay: 30, maxFuel: 20 });
  const assignments = config.agents.map((a, i) => ({ agentId: a.id, type: (i === 0 ? 'supply' : 'patrol') as const }));
  const match = new Match(config, assignments, 'A');

  const info1 = match.getDayStartInfo();
  assert.equal(info1.day, 1);
  // 全道路 smooth
  for (const [, st] of Object.entries(info1.roadStates)) assert.equal(st, 'smooth');
  // 在庫 = 最大
  for (const s of config.spots) assert.equal(info1.inventory[s.id], s.maxInventory);

  // 空提出でも進行する
  match.submitDay({ actions: [] }, 5);
  assert.equal(match.currentDay, 2);
  match.submitDay({ actions: [] }, 5);
  match.submitDay({ actions: [] }, 5);
  assert.ok(match.finished);
  const score = match.getScore();
  assert.equal(score.days.length, 3);
  assert.equal(score.totalResponseTimeMs, 15);
});

test('Match: 巡回でうどんを獲得しスコアに反映', () => {
  // 手作りの小マップ: 巡回車がスポットに到達できる。
  const cells: Cell[] = [
    { coord: { q: 0, r: 0 }, terrain: 'plain' },
    { coord: { q: 1, r: 0 }, terrain: 'plain', spotId: 0 },
    { coord: { q: 2, r: 0 }, terrain: 'plain', spotId: 1 },
  ];
  const spots: Spot[] = [
    { id: 0, coord: { q: 1, r: 0 }, series: 1, maxInventory: 3 },
    { id: 1, coord: { q: 2, r: 0 }, series: 2, maxInventory: 3 },
  ];
  const config = {
    cells,
    spots,
    agents: [{ id: 0, start: { q: 0, r: 0 } }],
    days: 2,
    stepsPerDay: 20,
    maxFuel: 20,
    congestionThreshold: 6,
    jamThreshold: 14,
    teamCount: 1,
  };
  const match = new Match(config, [{ agentId: 0, type: 'patrol' }], 'A');
  const day1 = match.submitDay({
    actions: [
      { agentId: 0, commands: [{ type: 'move', to: { q: 1, r: 0 } }, { type: 'move', to: { q: 2, r: 0 } }] },
    ],
  });
  assert.equal(day1.dayTypeCount, 2); // 系列1と2
  assert.deepEqual(day1.dayCollected, { 1: 1, 2: 1 });
  match.submitDay({ actions: [{ agentId: 0, commands: [] }] }); // 2日目は動かない
  const score = match.getScore();
  assert.equal(score.typeCount, 2);
  assert.equal(score.totalBalls, 2);
});

// --- 勝敗判定 -------------------------------------------------------------

test('compareTeams の優先順位', () => {
  const base: TeamScore = {
    teamId: 'x', typeCount: 3, typeCountCumulative: 10, totalBalls: 20,
    totalResponseTimeMs: 100, ballsBySeries: {}, days: [],
  };
  const more = { ...base, typeCount: 4 };
  assert.ok(compareTeams(more, base) < 0); // more が上位

  const sameType = { ...base };
  const moreCum = { ...base, typeCountCumulative: 11 };
  assert.ok(compareTeams(moreCum, sameType) < 0);

  const moreBalls = { ...base, totalBalls: 21 };
  assert.ok(compareTeams(moreBalls, base) < 0);

  const faster = { ...base, totalResponseTimeMs: 50 };
  assert.ok(compareTeams(faster, base) < 0); // 回答時間少ない方が上位

  assert.equal(compareTeams(base, { ...base }), 0); // 引き分け
});

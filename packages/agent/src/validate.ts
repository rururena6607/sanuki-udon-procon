/**
 * 提出前のローカル検証。
 *
 * engine の `simulateDay` を使い、DayStartInfo と同じ初期条件で1日を再現して
 * 各エージェントの `invalid` フラグを確認する。brain は無効回答を出さない設計だが、
 * 万一に備えた安全網として使う（無効なエージェントのコマンドは空＝待機に差し替える）。
 */
import type {
  AgentDayAction,
  AgentDayResult,
  DayStartInfo,
  MatchConfig,
} from '@udon/engine';
import { GameMap, simulateDay } from '@udon/engine';

/** DayStartInfo と提出案から1日をローカルシミュレーションする。 */
export function localSimulate(
  config: MatchConfig,
  info: DayStartInfo,
  actions: AgentDayAction[],
): AgentDayResult[] {
  const map = new GameMap(config.cells, config.spots);
  const commandsByAgent = new Map(actions.map((a) => [a.agentId, a.commands]));
  const runtimes = info.agents.map((a) => ({
    agentId: a.agentId,
    type: a.type,
    startPos: a.pos,
    startFuel: a.type === 'patrol' ? (a.fuel ?? config.maxFuel) : 0,
    commands: commandsByAgent.get(a.agentId) ?? [],
  }));
  const out = simulateDay({
    map,
    roadStates: info.roadStates,
    stepsPerDay: config.stepsPerDay,
    maxFuel: config.maxFuel,
    agents: runtimes,
    inventory: { ...info.inventory }, // simulateDay は破壊的なのでコピー
  });
  return out.agents;
}

/** 全エージェントが有効か。 */
export function allValid(results: AgentDayResult[]): boolean {
  return results.every((r) => !r.invalid);
}

/**
 * 提出案を検証し、無効なエージェントがあればそのコマンドを空（待機）に差し替えて返す。
 * 返り値: サニタイズ済み actions と、元案が全て有効だったか。
 */
export function sanitize(
  config: MatchConfig,
  info: DayStartInfo,
  actions: AgentDayAction[],
): { actions: AgentDayAction[]; wasValid: boolean; reasons: string[] } {
  const results = localSimulate(config, info, actions);
  if (allValid(results)) return { actions, wasValid: true, reasons: [] };

  const invalidIds = new Set(results.filter((r) => r.invalid).map((r) => r.agentId));
  const reasons = results
    .filter((r) => r.invalid)
    .map((r) => `agent ${r.agentId}: ${r.invalidReason ?? 'unknown'}`);
  const fixed = actions.map((a) =>
    invalidIds.has(a.agentId) ? { agentId: a.agentId, commands: [] } : a,
  );
  return { actions: fixed, wasValid: false, reasons };
}

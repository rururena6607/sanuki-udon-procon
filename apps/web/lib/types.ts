/** リプレイ JSON 形式（CONTRACT §4）。visualizer が消費する。 */
import type {
  AgentAssignment,
  DayResult,
  MatchConfig,
  RoadState,
  TeamScore,
} from '@udon/engine';

export interface MatchReplay {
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

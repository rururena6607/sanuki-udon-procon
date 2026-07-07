/** 讃岐うどんテーマの配色定義。落ち着いた和風。 */
import type { RoadState, TerrainType } from '@udon/engine';

export const TERRAIN_COLORS: Record<TerrainType, string> = {
  plain: '#a7c98b', // 平地: 抹茶がかった緑
  mountain: '#9a8467', // 山地: 茶褐色
  pond: '#7fb4c9', // 池: 水色
  road: '#d8cfc0', // 道路（基本色、状態で上書き）
};

export const ROAD_COLORS: Record<RoadState, string> = {
  smooth: '#8bbf6f', // 順調: 緑
  congested: '#e0b64a', // 混雑: 黄
  jam: '#d16a5a', // 渋滞: 赤
};

export const ROAD_LABELS: Record<RoadState, string> = {
  smooth: '順調',
  congested: '混雑',
  jam: '渋滞',
};

export const TERRAIN_LABELS: Record<TerrainType, string> = {
  plain: '平地',
  mountain: '山地',
  pond: '池 (進入不可)',
  road: '道路',
};

/** 系列(うどんの種類)ごとの色。落ち着いた和の色名イメージ。 */
export const SERIES_COLORS = [
  '#c0504d', // 紅
  '#4f81a8', // 藍
  '#e0a458', // 山吹
  '#7ea16b', // 若草
  '#8e6fa8', // 藤
  '#c97e9b', // 撫子
  '#5aa6a0', // 青碧
  '#b5893f', // 黄土
];

export function seriesColor(series: number): string {
  return SERIES_COLORS[(series - 1) % SERIES_COLORS.length];
}

/** エージェント種別の色。巡回車=青系, 補給車=橙系。 */
export const AGENT_COLORS = {
  patrol: '#2f6f9f',
  supply: '#e08a3c',
} as const;

/** チーム表示色（ボード枠・スコアボード用）。 */
export const TEAM_COLORS = ['#b4513f', '#3f7ab4', '#5b9e6a', '#9a6fb0', '#c78a3d'];

export function teamColor(index: number): string {
  return TEAM_COLORS[index % TEAM_COLORS.length];
}

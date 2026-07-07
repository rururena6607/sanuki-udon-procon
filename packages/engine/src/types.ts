/**
 * ドメイン型定義 — プロコン競技『うどん収集』ゲーム。
 * 仕様書（表1・各節）に対応するデータ構造をここに集約する。
 */

// ---------------------------------------------------------------------------
// 六角座標 (axial coordinates)
// ---------------------------------------------------------------------------

/** 六角セルの軸座標。隣接は6方向。 */
export interface Hex {
  q: number;
  r: number;
}

// ---------------------------------------------------------------------------
// 地形 (表1 セルの地形タイプ一覧)
// ---------------------------------------------------------------------------

export type TerrainType = 'plain' | 'mountain' | 'pond' | 'road';

/** 道路の3状態: 順調 / 混雑 / 渋滞 */
export type RoadState = 'smooth' | 'congested' | 'jam';

/** 地形ごとの移動ステップ数（道路は状態依存なので別表）。池は進入不可。 */
export const TERRAIN_STEPS: Record<Exclude<TerrainType, 'road'>, number> = {
  plain: 2,
  mountain: 3,
  pond: Infinity, // 進入不可
};

/** 道路状態ごとの移動ステップ数。順調1 / 混雑2 / 渋滞4。 */
export const ROAD_STEPS: Record<RoadState, number> = {
  smooth: 1,
  congested: 2,
  jam: 4,
};

/** 地形ごとの消費燃料。池は進入不可のため無し。 */
export const TERRAIN_FUEL: Record<Exclude<TerrainType, 'pond'>, number> = {
  plain: 1,
  mountain: 2,
  road: 1,
};

// ---------------------------------------------------------------------------
// セル / スポット
// ---------------------------------------------------------------------------

export interface Cell {
  coord: Hex;
  terrain: TerrainType;
  /** このセルにスポットがある場合、そのスポットID。 */
  spotId?: number;
}

/**
 * スポット。平地セルに設置される。
 * series はうどんの系列(=種類)を表す。同系列のスポットは同じ種類のうどん。
 */
export interface Spot {
  id: number;
  coord: Hex;
  /** 系列番号 (1 〜 スポット数)。うどんの種類に対応。 */
  series: number;
  /** 最大在庫数 (1 〜 チームのエージェント数)。各日開始時にこの値まで補充。 */
  maxInventory: number;
}

// ---------------------------------------------------------------------------
// エージェント
// ---------------------------------------------------------------------------

export type AgentType = 'patrol' | 'supply'; // 巡回車 / 補給車

/** マップ構成で与えられるエージェント初期情報。 */
export interface AgentConfig {
  id: number;
  /** 初期位置（スポットの無い平地）。 */
  start: Hex;
}

/** プレイヤーが試合開始時に指定するエージェントのタイプ割当。 */
export interface AgentAssignment {
  agentId: number;
  type: AgentType;
}

// ---------------------------------------------------------------------------
// 行動コマンド
// ---------------------------------------------------------------------------

export type Command =
  | { type: 'move'; to: Hex } // 隣接セルへ移動
  | { type: 'wait'; steps: number }; // 指定ステップ待機

/** あるエージェントの1日分の行動列。 */
export interface AgentDayAction {
  agentId: number;
  commands: Command[];
}

/** 1チームの1日分の回答。 */
export interface DaySubmission {
  actions: AgentDayAction[];
}

// ---------------------------------------------------------------------------
// 試合構成
// ---------------------------------------------------------------------------

export interface MatchConfig {
  cells: Cell[];
  spots: Spot[];
  agents: AgentConfig[];
  /** 試合日数。 */
  days: number;
  /** 1日あたりのステップ数。 */
  stepsPerDay: number;
  /** 巡回車の最大燃料積載量（全巡回車共通）。 */
  maxFuel: number;
  /** 混雑基準値: traffic < この値 → 順調。 */
  congestionThreshold: number;
  /** 渋滞基準値: この値 <= traffic → 渋滞。 */
  jamThreshold: number;
  /** 参加チーム数（交通量の平均に使用）。 */
  teamCount: number;
}

// ---------------------------------------------------------------------------
// シミュレーション結果
// ---------------------------------------------------------------------------

/** 1エージェントの1日の実行結果。 */
export interface AgentDayResult {
  agentId: number;
  type: AgentType;
  /** ステップごとの占有セル（長さ = stepsPerDay）。可視化用。 */
  path: Hex[];
  /** 日終了時の位置。 */
  endPos: Hex;
  /** 日終了時の燃料（巡回車のみ、補給車は undefined）。 */
  endFuel?: number;
  /** その日この巡回車が獲得したうどん (series -> 玉数)。 */
  collected: Record<number, number>;
  /** 無効な回答が発生したか。 */
  invalid: boolean;
  /** 無効理由（デバッグ用）。 */
  invalidReason?: string;
}

/** 1チームの1日の実行結果。 */
export interface DayResult {
  day: number;
  roadStates: Record<string, RoadState>; // cellKey -> state
  agents: AgentDayResult[];
  /** この日、道路セルごとに全エージェントが滞在したステップ数の合計。cellKey -> steps。 */
  stayStepsByCell: Record<string, number>;
  /** この日チームが獲得した系列ごとの玉数。 */
  dayCollected: Record<number, number>;
  /** この日の獲得種類数。 */
  dayTypeCount: number;
}

/** 試合を通じた1チームの集計。 */
export interface TeamScore {
  teamId: string;
  /** 試合を通じて獲得した種類数（distinct series）。 */
  typeCount: number;
  /** 各日の種類数の累計。 */
  typeCountCumulative: number;
  /** 玉数の総和。 */
  totalBalls: number;
  /** 回答時間の累積（ms）。少ないほど良い。 */
  totalResponseTimeMs: number;
  /** 系列ごとの総獲得玉数。 */
  ballsBySeries: Record<number, number>;
  days: DayResult[];
}

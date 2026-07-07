# 統合契約 (CONTRACT)

このファイルは、`server` / `visualizer` / `agent` の各パッケージが**共通して従うインターフェース**を定義する。
土台の `@udon/engine` は完成済み（`packages/engine`）。各パッケージはこの契約に厳密に従うこと。

## 1. モノレポ構成

```
sanuki-udon-procon/
  package.json              # npm workspaces ルート
  tsconfig.base.json
  packages/engine/          # 完成済み。コアシミュレーション。@udon/engine として import。
  packages/server/          # 【担当】HTTP サーバー + 自己対戦リプレイ生成
  packages/agent/           # 【担当】サンプルAIクライアント
  apps/visualizer/          # 【担当】React/Canvas 六角マップ可視化
```

- 全パッケージ TypeScript / ESM (`"type": "module"`, `module: NodeNext`)。`tsconfig.base.json` を extends。
- engine への依存は `"@udon/engine": "*"`（workspace）。import は `import { ... } from '@udon/engine'`。
- engine は `packages/engine/dist` にビルド済み。型も含まれる。

## 2. @udon/engine の公開API（抜粋）

型（`packages/engine/src/types.ts` が正）:

- `Hex { q:number; r:number }` — 六角 axial 座標。隣接6方向。
- `TerrainType = 'plain'|'mountain'|'pond'|'road'`
- `RoadState = 'smooth'|'congested'|'jam'`
- `Cell { coord:Hex; terrain:TerrainType; spotId?:number }`
- `Spot { id:number; coord:Hex; series:number; maxInventory:number }`
- `AgentType = 'patrol'|'supply'`（巡回車 / 補給車）
- `AgentConfig { id:number; start:Hex }`
- `AgentAssignment { agentId:number; type:AgentType }`
- `Command = {type:'move'; to:Hex} | {type:'wait'; steps:number}`
- `AgentDayAction { agentId:number; commands:Command[] }`
- `DaySubmission { actions:AgentDayAction[] }`
- `MatchConfig { cells:Cell[]; spots:Spot[]; agents:AgentConfig[]; days:number; stepsPerDay:number; maxFuel:number; congestionThreshold:number; jamThreshold:number; teamCount:number }`
- `AgentDayResult { agentId; type; path:Hex[]; endPos:Hex; endFuel?:number; collected:Record<series,balls>; invalid:boolean; invalidReason?:string }`
  - `path` は長さ `stepsPerDay` の各ステップ占有セル（アニメーション用）。
- `DayResult { day; roadStates:Record<cellKey,RoadState>; agents:AgentDayResult[]; stayStepsByCell; dayCollected:Record<series,balls>; dayTypeCount:number }`
- `TeamScore { teamId; typeCount; typeCountCumulative; totalBalls; totalResponseTimeMs; ballsBySeries; days:DayResult[] }`

関数・クラス:

- `class Match(config, assignments:AgentAssignment[], teamId?)` — 単一チームの試合進行。
  - `.currentDay: number` / `.finished: boolean`
  - `.getDayStartInfo(): DayStartInfo` — 当日の道路状態・各エージェント位置&燃料・在庫。
  - `.submitDay(submission:DaySubmission, responseTimeMs?): DayResult`
  - `.getScore(): TeamScore`
  - `.setExternalStay(day, stayByCell)` — 他チームの滞在ステップ注入（交通量集計用）。
- `DayStartInfo { day; roadStates:Record<cellKey,RoadState>; agents:{agentId;type;pos:Hex;fuel?:number}[]; inventory:Record<spotId,number> }`
- `generateMap(options?): MatchConfig` — 決定的マップ生成。options: `{seed,radius,agentCount,spotCount,seriesCount,days,stepsPerDay,maxFuel,congestionThreshold,jamThreshold,teamCount,mountainRatio,pondRatio,roadSeeds,roadLength}`。
- `compareTeams(a,b)` / `rankTeams(scores): {rank,score}[]` — 勝敗判定。
- hex ユーティリティ: `hexKey(h)`, `hexFromKey(k)`, `hexEquals`, `hexAdd`, `hexNeighbors`, `hexAdjacent`, `hexDistance`, `HEX_DIRECTIONS`。
- `simulateDay(input): SimulateDayOutput` — 低レベル（通常は Match 経由で十分）。
- `class Rng(seed)` — 決定的乱数。

`cellKey` は `hexKey(h)` = `"q,r"` 文字列。

## 3. HTTP プロトコル（server ⇄ agent）

ベース: `http://<host>:<port>`。JSON。認証は `token` クエリ/ボディ（チーム識別）。

| メソッド | パス | 用途 | ボディ/クエリ | レスポンス |
|---|---|---|---|---|
| GET | `/api/health` | 死活 | — | `{ok:true}` |
| POST | `/api/match` | 試合作成（管理） | `{ mapOptions?:MapGenOptions, teams:{teamId:string,token:string}[] }` | `{matchId:string}` |
| GET | `/api/match/:id/config?token=` | マップ構成取得 | — | `{config:MatchConfig, agents:AgentConfig[]}` |
| POST | `/api/match/:id/assign` | タイプ指定 | `{token, assignments:AgentAssignment[]}` | `{ok:true}` |
| GET | `/api/match/:id/day?token=` | 当日開始情報 | — | `DayStartInfo`（自チーム分）+ `{finished:boolean}` |
| POST | `/api/match/:id/day` | 当日回答提出 | `{token, submission:DaySubmission}` | `{result:DayResult, valid:boolean}` |
| GET | `/api/match/:id/status` | 公開状況 | — | `{day, finished, ranking:{rank,teamId,...}[]}` |
| GET | `/api/match/:id/replay` | フルリプレイ | — | `MatchReplay`（下記） |

- 全チームが当日の提出を終えると、サーバーは翌日へ進める（各チームの滞在ステップを他チームへ `setExternalStay` で反映）。
- 提出フォーマット不正・容量過大は `valid:false` / HTTP 400。仕様の「有効/無効」に対応。

## 4. リプレイ JSON 形式（server が生成、visualizer が消費）

```ts
interface MatchReplay {
  config: MatchConfig;
  teams: string[];                     // teamId 一覧
  assignments: Record<string, AgentAssignment[]>;  // teamId -> assignments
  days: Array<{
    day: number;
    roadStates: Record<string, RoadState>;         // 全チーム共通
    results: Record<string, DayResult>;            // teamId -> その日の結果
    inventoryStart: Record<string, Record<number, number>>; // teamId -> spotId -> 開始在庫
  }>;
  scores: TeamScore[];
  ranking: Array<{ rank: number; teamId: string }>;
}
```

- server は `packages/server` 内に **自己対戦スクリプト**（`npm run replay` 等）を持ち、組み込みの簡易ボット複数で1試合を回して `replay.json`（既定 `apps/visualizer/public/replay.json` にも出力可）を書き出す。
- visualizer は `replay.json` を読み込んで再生する。サーバー無しでも動作すること（`public/replay.json` を同梱）。

## 5. visualizer の要件

- Vite + React + TypeScript。`apps/visualizer`。
- Canvas か SVG で六角グリッドを描画。地形を色分け:
  - 平地=緑, 山地=茶/灰, 池=水色（進入不可の見た目）, 道路=状態で色変化（順調/混雑/渋滞）。
- スポットをアイコン+系列色で表示、在庫数を表示。エージェントを巡回車/補給車で区別（色・形）。
- 日送り（Day 1..N）とステップ再生（`path` に沿ってアニメーション）。再生/一時停止/速度。
- スコアボード: 種類数・玉数・順位。チーム切替（`teams`）。
- 参照デザイン: 仕様書は「うどん収集(讃岐うどん)」がテーマ。落ち着いた和風配色可。
- ライト/ダーク両対応が望ましいが必須ではない。

## 6. agent（サンプルAI）の要件

- `packages/agent`。engine を import。HTTP プロトコル(§3)でサーバーに接続するクライアント + 意思決定ロジック。
- 巡回車: 未訪問スポットを種類数最大化を狙って巡回（近い&新系列を優先）。燃料と残ステップを考慮し到達可能な範囲で貪欲に。
- 補給車: 燃料が減った巡回車に追随/合流して補給。
- 経路探索: 地形ステップ数を重みにしたダイクストラ（道路状態も考慮）。engine の `hexNeighbors` 等を利用。
- CLI: `npm run play -- --server http://localhost:8080 --match <id> --token <t>` で1試合を戦い切る。
- engine のルールに従い、無効回答を出さないこと（提出前に自前で検証可能: 隣接・燃料・残ステップ）。

## 7. 実装上の注意

- 破壊的変更を engine に入れないこと（土台は固定）。不足があれば TODO コメントで報告。
- 各パッケージに最小の README と `npm run dev` / `build` を用意。
- Windows 環境（PowerShell）。パスは相対で。ポート既定 8080（server）、5173（vite）。
- lint 相当: `tsc --noEmit` が通ること。

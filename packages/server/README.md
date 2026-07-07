# @udon/server

プロコン競技『うどん収集』の **HTTP サーバー** と **自己対戦リプレイ生成** を提供する。
`@udon/engine` を土台に、複数チームの試合をメモリ内で進行させる。

## 起動

```bash
# 開発起動（ルートから）: tsx watch でホットリロード、既定ポート 8080
npm run server

# パッケージ単体で
npm run dev   --workspace packages/server   # tsx watch
npm run start --workspace packages/server   # tsx（単発起動）
npm run build --workspace packages/server   # dist へ tsc ビルド

# ポート変更
PORT=9000 npm run start --workspace packages/server
```

起動すると `http://localhost:8080` で待ち受ける。

## 自己対戦リプレイ生成

組み込みの簡易ボット（2〜4チーム）で1試合を最後まで回し、
CONTRACT §4 の `MatchReplay` JSON を書き出す。

```bash
npm run replay --workspace packages/server
# 既定出力: packages/server/replay.json

# オプション
npm run replay --workspace packages/server -- \
  --out ./out.json --seed 42 --days 6 --teams 3 \
  --agents 5 --spots 10 --radius 5
```

| オプション | 意味 | 既定 |
|---|---|---|
| `--out <path>` | 出力先（`cwd` 基準の相対可） | `packages/server/replay.json` |
| `--seed <N>` | マップ生成シード | `1` |
| `--days <N>` | 試合日数 | engine 既定(6) |
| `--teams <N>` | チーム数（2〜4にクランプ） | `3` |
| `--agents <N>` | エージェント数 | engine 既定(5) |
| `--spots <N>` | スポット数 | engine 既定(10) |
| `--radius <N>` | 六角ボード半径 | engine 既定(5) |

> 既定出力先は visualizer の `public` ではなく `packages/server/replay.json`。
> visualizer へ渡す場合は `--out ../../apps/visualizer/public/replay.json` 等を明示すること。

実行後、コンソールに要約（道路状態の日別推移・スコア・順位・最大玉数）を出力する。

## 簡易ボット

- **巡回車 (patrol)**: 未訪問スポットへ地形コスト最短（ダイクストラ）で向かう貪欲。
  種類数を増やすため未獲得系列を優先。残ステップ・燃料を自前検証し無効回答を出さない。
- **補給車 (supply)**: 最寄りの道路セルへ移動し待機。交通量を発生させ道路状態を変化させる。
- 既定タイプ割当は約2割を補給車、残りを巡回車。

## HTTP エンドポイント（CONTRACT §3）

ベース: `http://<host>:<port>`。JSON。`token`（クエリ or ボディ）でチーム識別。

| メソッド | パス | 用途 | ボディ/クエリ | レスポンス |
|---|---|---|---|---|
| GET | `/api/health` | 死活 | — | `{ ok:true }` |
| POST | `/api/match` | 試合作成 | `{ mapOptions?, teams:[{teamId,token}] }` | `{ matchId }` |
| GET | `/api/match/:id/config?token=` | マップ構成 | — | `{ config, agents }` |
| POST | `/api/match/:id/assign` | タイプ指定 | `{ token, assignments }` | `{ ok:true }` |
| GET | `/api/match/:id/day?token=` | 当日開始情報 | — | `DayStartInfo + { finished, waiting }` |
| POST | `/api/match/:id/day` | 当日回答提出 | `{ token, submission, responseTimeMs? }` | `{ result, valid }` |
| GET | `/api/match/:id/status` | 公開状況 | — | `{ day, finished, ranking[] }` |
| GET | `/api/match/:id/replay` | フルリプレイ | — | `MatchReplay`（§4） |

### 進行モデル

- `POST /api/match` 時に `generateMap(mapOptions)` でマップを生成し、`teamCount` を
  参加チーム数に一致させる。各チームに `Match` を1つずつ生成する。
- **道路状態は全チーム共通**。ある日 d の全チーム提出が揃った時点で、各チームへ
  「自分以外の合計滞在ステップ」を `Match.setExternalStay(d, ...)` で注入する。
  engine は `agg = (自チーム + 他チーム) / teamCount` で道路状態を決めるため、
  これで全チームの道路状態が一致し、翌日以降に反映される。
- あるチームが当日を提出済みで他チーム待ちの間、`GET /day` は `waiting:true`、
  `POST /day` は `409` を返す。全チーム提出で翌日へ進む。

### エラー応答

- 提出フォーマット不正・過大: `400 { valid:false, error }`。
- 無効 token: `401`、試合/未存在: `404`、二重提出（他チーム待ち）: `409`。
- ゲーム内の無効回答（隣接違反・燃料/ステップ不足）は提出自体は受理され
  （`valid:true`）、`result.agents[].invalid = true` として表現される。

## モジュール構成

| ファイル | 役割 |
|---|---|
| `src/index.ts` | listen するだけのエントリポイント |
| `src/app.ts` | Express アプリ本体（`createApp()` を export） |
| `src/store.ts` | `MatchSession`（日進行ゲート・集計・リプレイ生成）/ `MatchStore` |
| `src/bot.ts` | 簡易ボット（ダイクストラ経路・巡回/補給の行動計画） |
| `src/replay.ts` | 自己対戦 CLI（`MatchReplay` を書き出す） |

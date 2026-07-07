# さぬきうどん収集 プロコン競技システム

プロコン競技部門『うどん収集』ゲームの再現実装。六角形マップ上で **巡回車 / 補給車** エージェントを操作し、
スポットを巡って **うどん（系列＝種類）** を集める対戦シミュレーション。

仕様（要約）:
- 六角グリッド、地形は **平地(2歩/燃料1) / 山地(3歩/燃料2) / 池(進入不可) / 道路(順調1・混雑2・渋滞4歩/燃料1)**。
- **道路状態**は前日・前々日の交通量（全チーム滞在ステップ数の平均）と閾値で決まる。1日目は全て順調。
- **スポット**は系列(種類)を持ち、各日開始時に最大在庫まで補充。巡回車が到達すると在庫を1消費して1玉獲得（同日同スポットは初回のみ）。
- **巡回車**は燃料を消費し、**補給車**と同席すると満タンに補給される。補給車はうどんを獲得しない。
- **勝敗判定**: ①種類数 → ②種類数の日次累計 → ③玉数総和 → ④回答時間の累積（少）→ 引き分け。

## 構成 (npm workspaces / TypeScript)

| パッケージ | 役割 |
|---|---|
| `packages/engine` | コアシミュレーション（座標・地形・燃料・補給・収集・交通量・勝敗判定）。全体の土台。 |
| `packages/server` | HTTP サーバー（POST/GET プロトコル、複数チーム試合進行、勝敗判定）＋自己対戦リプレイ生成。 |
| `packages/agent`  | サンプルAI（巡回車/補給車の意思決定・経路探索）＋サーバー接続クライアント。 |
| `apps/visualizer` | React/Canvas 六角マップ可視化（Vite。ローカル確認用）。 |
| `apps/web`        | **Next.js アプリ（Vercel デプロイ対象）**。ビジュアライザ＋対戦API＋ライブ対戦サーバーを1つに統合。 |

統合インターフェースは [`CONTRACT.md`](./CONTRACT.md)、デプロイは [`DEPLOY.md`](./DEPLOY.md) を参照。

## セットアップ

```bash
npm install          # 全ワークスペースの依存を一括インストール
npm run build:engine # engine を dist にビルド（他パッケージが参照）
```

## 使い方

```bash
# エンジンのテスト
npm test

# サーバー起動（既定 :8080）
npm run server

# 自己対戦リプレイを生成（visualizer 用データ）
npm run replay --workspace packages/server

# サンプルAIのセルフチェック（サーバー不要）
npm run selfcheck --workspace packages/agent

# ビジュアライザ（Vite・既定 :5173）
npm run viz

# Next.js アプリ（ビジュアライザ＋API＋対戦サーバー・既定 :3000）
npm run web
```

## デプロイ

`apps/web`（Next.js）を Vercel にデプロイする。手順は [`DEPLOY.md`](./DEPLOY.md)。
Vercel プロジェクトの **Root Directory を `apps/web`** に設定するだけ。

## 開発メモ
- engine は破壊的変更を避ける固定土台。ルールの正は `packages/engine/src/` のコードとコメント。
- 座標は axial `Hex{q,r}`、`cellKey = "q,r"`。

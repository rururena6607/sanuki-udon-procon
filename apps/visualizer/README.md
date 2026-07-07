# うどん収集 ビジュアライザ

プロコン競技『うどん収集』の**リプレイ可視化アプリ**。Vite + React + TypeScript + Canvas。
`public/replay.json`（CONTRACT §4 の `MatchReplay` 形式）を読み込み、六角マップ上でチームの巡回・補給・獲得を再生する。

## 起動

```bash
# 開発サーバー（http://localhost:5173）
npm run viz            # = npm run dev --workspace apps/visualizer

# 本番ビルド（tsc 型チェック + vite build → dist/）
npm run build --workspace apps/visualizer

# 型チェックのみ
npm run typecheck --workspace apps/visualizer
```

## フィクスチャ（開発用 replay.json）の生成

サーバーは別担当で並行実装中のため、開発用に自前でリプレイを生成する。
`@udon/engine` の `generateMap` + `Match` を使い、簡単な貪欲ボット（巡回車=近い&新系列優先で
うどん獲得 / 補給車=スポット群へ合流）で 3 チーム × 4 日を回して `public/replay.json` に書き出す。

```bash
npx tsx apps/visualizer/scripts/gen-replay.ts
```

- 出力先: `apps/visualizer/public/replay.json`
- 提出前に隣接・燃料・残ステップを engine の `simulateDay` が検証済み。生成ログに「無効回答=0」と出る。
- このフィクスチャは形式さえ CONTRACT §4 に合っていれば、後でサーバーの本物のリプレイに差し替え可能。

## 画面構成

- **六角マップ (Canvas)**: ホイールで拡大縮小、ドラッグでパン。
  - 地形色分け: 平地=緑 / 山地=茶（△陰影）/ 池=水色（斜線ハッチ=進入不可）/ 道路=状態色（順調=緑・混雑=黄・渋滞=赤）。
  - スポット: 丼アイコン＋**系列色**、その日の開始在庫数と系列番号を表示。
  - エージェント: 巡回車=青い丸 / 補給車=橙の四角。軌跡を薄く描画し、`path` に沿って補間アニメーション。
- **再生コントロール**: Day セレクタ / 再生・一時停止 / ステップ送り・戻し / スクラブバー / 速度 (0.5〜4×)。
- **スコアボード**: 種類数・種類数累計・玉数・順位。系列ごとの獲得玉数バー、本日の獲得。行クリックでチーム切替。
- **チーム切替**: ヘッダーのボタン、またはスコアボードの行から選択チームの世界を表示。
- **凡例**: 地形・道路状態・エージェント種別・系列色。

## データの流れ

```
@udon/engine (generateMap + Match) ──(gen-replay.ts)──▶ public/replay.json ──(fetch)──▶ React/Canvas
```

`replay.json` が見つからない場合はエラー画面に生成コマンドを表示する。

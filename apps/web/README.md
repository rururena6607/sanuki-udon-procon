# @udon/web — Next.js アプリ（Vercel デプロイ対象）

プロコン競技『うどん収集』の **ビジュアライザ + 対戦API + ライブ対戦サーバー** を
Next.js (App Router) 1つにまとめた、Vercel にデプロイ可能なアプリ。

- 画面: 六角マップ・エージェント再生・スコアボード・凡例、そして
  **「対戦を生成」パネル**（エンジンAPIでその場に自己対戦を生成）。
- API: `@udon/engine` を使った HTTP プロトコル一式（下表）。
- **サーバーレス対応**: 試合状態は「マップ構成 + 提出アクションの追記ログ」として保存し、
  リクエストごとに決定的に再構築する。保存先は環境変数があれば Upstash/Vercel KV、
  無ければメモリ（単一インスタンス）。

## ローカル起動

```bash
# リポジトリルートで一度だけ
npm install

# 開発サーバー（:3000）
npm run web
#   or: npm run dev --workspace apps/web

# 本番相当
npm run build --workspace apps/web   # prebuild で engine/server を tsc → dist、その後 next build
npm run start --workspace apps/web
```

## API エンドポイント

| メソッド | パス | 用途 |
|---|---|---|
| GET  | `/api/health` | 死活（`persistent` は KV 構成有無） |
| GET  | `/api/replay?seed=&teams=&days=&agentCount=&spotCount=&radius=` | 自己対戦リプレイ生成 |
| POST | `/api/match` | 試合作成 `{ mapOptions?, teams:[{teamId,token}] }` → `{ matchId }` |
| GET  | `/api/match/:id/config?token=` | マップ構成 |
| POST | `/api/match/:id/assign` | タイプ指定 `{ token, assignments }` |
| GET  | `/api/match/:id/day?token=` | 当日開始情報（`waiting`/`finished` 付き） |
| POST | `/api/match/:id/day` | 当日回答 `{ token, submission, responseTimeMs? }` |
| GET  | `/api/match/:id/status` | 順位 |
| GET  | `/api/match/:id/replay` | フルリプレイ |

`packages/agent` のサンプルAI CLI をそのまま接続できる:

```bash
# 1チームの試合を作成して token を控える（POST /api/match）
npm run play --workspace packages/agent -- --server http://localhost:3000 --match <id> --token <t>
```

## 永続化（本番・複数インスタンス）

Vercel はサーバーレスのため、複数インスタンス間で状態を共有するには KV が必要。
次のいずれかの環境変数を設定すると Redis バックエンドが有効になる（未設定ならメモリ）:

- Upstash: `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`
- Vercel KV: `KV_REST_API_URL`, `KV_REST_API_TOKEN`

`/api/replay`（ビジュアライザの既定表示）は状態を持たないため、KV 無しでも常に動作する。

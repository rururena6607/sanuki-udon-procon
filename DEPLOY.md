# デプロイ手順（Vercel）

デプロイ対象は Next.js アプリ `apps/web`（ビジュアライザ + 対戦API + ライブ対戦サーバー）。
npm workspaces のモノレポなので、**Vercel プロジェクトの Root Directory を `apps/web` に設定**する。
`apps/web` の `build` は `prebuild` で `@udon/engine` / `@udon/server` を先に tsc ビルドしてから `next build` する。

## A. GitHub 連携でデプロイ（推奨）

1. リポジトリを GitHub に push（[README](./README.md) 参照）。
2. https://vercel.com/new でこの GitHub リポジトリをインポート。
3. 設定:
   - **Root Directory**: `apps/web`
   - Framework Preset: **Next.js**（自動検出）
   - Build/Install/Output: 既定のまま（Install=`npm install`、Build=`npm run build`、Output=`.next`）
4. Deploy。以後 push で自動デプロイ。

## B. Vercel CLI でデプロイ

```bash
npm i -g vercel
cd apps/web
vercel            # 初回: プロジェクト作成（Root Directory は apps/web のまま）
vercel --prod     # 本番デプロイ
```

## 永続化（任意 / 本番の複数インスタンス対応）

サーバーレスでライブ対戦の状態を確実に共有するには KV を接続する。未設定でも
`/api/replay`（ビジュアライザの既定表示）と単一インスタンス内の対戦は動作する。

- Vercel ダッシュボード → Storage → **KV (Upstash Redis)** を作成しプロジェクトに接続すると、
  `KV_REST_API_URL` / `KV_REST_API_TOKEN` が自動で環境変数に入る。
- あるいは Upstash を直接使い、`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` を設定。

`GET /api/health` の `persistent: true` で KV 有効を確認できる。

## 確認

- `/` … ビジュアライザ。「対戦を生成」でエンジンAPIからその場に自己対戦を生成。
- `/api/health` … `{ ok: true, persistent: <bool> }`
- `/api/replay?seed=1&teams=3&days=6` … MatchReplay JSON

## 注意

- Node.js 20 以上（`package.json` engines）。Vercel の Node バージョンは 20/22 を選択。
- 静的エクスポートではない（API ルート＝サーバーレス関数を使うため）。

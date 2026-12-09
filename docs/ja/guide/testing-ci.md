---
id: guide/testing-ci
title: テスト・CI・外部公開
description: Vitest のユニット・Nuxt 統合テスト、ドキュメント品質検証、GitHub Actions、Cloudflare Pages 独立デプロイ手順を解説します。
section: guide
order: 8
keywords:
  - vitest
  - ci
  - github actions
  - cloudflare pages
  - docs check
  - testing
---

<a id="commands"></a>
## テスト・品質チェックの構成

TxunOS は Vitest の 2 プロジェクト構成でテストを実行します。

- **ユニットテスト（`test/unit/`）**: `environment: 'node'`（DOM が必要な場合のみファイル先頭に `// @vitest-environment happy-dom`）。純粋関数・ドキュメント生成/検索/オフライン同期・Service Worker・Intent 解決を検証します。
- **Nuxt 統合テスト（`test/nuxt/`）**: `@nuxt/test-utils` の `environment: 'nuxt'` + `happy-dom`。コンポーザブル・コンポーネント・アプリ登録・Intent ウィンドウ配送を検証します。

```bash title="フル検証コマンド"
npm run docs:build
npm run docs:check
npm run lint
npm run typecheck
npm run test:unit -- --run
npm run test:nuxt -- --run
npm run build
npm run docs:site:build
npm run pack:workspaces
```

<a id="docs-validation"></a>
## ドキュメント CI 検証（`npm run docs:check`）

`npm run docs:check` は以下のいずれかに違反すると非ゼロ終了し、CI を失敗させます。

1. `docs/ja/` と `docs/en/` のページ ID 不一致（片側欠損）または重複 ID
2. 相対 `.md` リンクのファイル欠損、存在しないページ ID、または GitHub・描画 HTML 双方でのアンカー切れ
3. `docs/api-manifest.json` 指定シンボルの抽出失敗または日英説明の欠損
4. `docs/examples/` の `vue-tsc --noEmit` 型エラー、または Markdown 内 `sample="..."` コードブロックとの不一致
5. `layers/developer-docs/` の生成済みデータ・ランタイムの鮮度ズレ

<a id="cloudflare-pages"></a>
## 外部ドキュメントサイトの Cloudflare Pages 独立デプロイ

外部サイト（`sites/docs/`）は TxunOS 本体の GitHub Pages ビルドとは完全に分離された静的サイトです。Service Worker を持たず別オリジンとして配信するため、OS 本体のキャッシュと一切干渉しません。

| Cloudflare Pages 項目 | 設定値 |
|---|---|
| 対象リポジトリ | `mtsgi/txun`（Git 連携） |
| Production branch | `main` |
| Root directory | `/`（モノレポルート — `docs/` と `layers/core/` を参照するため） |
| Build command | `npm run docs:site:build` |
| Build output directory | `sites/docs/.output/public` |
| 環境変数 `NODE_VERSION` | `24`（または `22`） |
| 環境変数 `NUXT_PUBLIC_DOCS_SITE_URL` | 公開オリジン URL（例: `https://docs.txun.example` — canonical / sitemap 生成用） |

ローカルでの静的ビルド確認は次の手順で実行できます。

```bash title="外部サイトの静的ビルドとプレビュー"
npm run docs:site:build
npx --yes serve sites/docs/.output/public
```

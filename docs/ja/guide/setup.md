---
id: guide/setup
title: 環境構築
description: Node.js / npm の前提条件、ローカル開発サーバー起動、各種ビルド・ドキュメント生成コマンドを解説します。
section: guide
order: 2
keywords:
  - setup
  - install
  - npm ci
  - dev
  - build
  - 環境構築
---

<a id="prerequisites"></a>
## 前提条件

TxunOS は `package.json` の `volta` フィールドで基準となる Node.js / npm バージョンを管理しています（Node 22+ / 24 系のネイティブ TypeScript 実行に対応）。

```bash title="環境バージョン確認"
node -v
npm -v
```

<a id="installation"></a>
## インストールと起動

ルートディレクトリで `npm ci` を実行すると、全 npm Workspaces の依存解決に続いて `postinstall`（`docs:build` および `nuxt prepare`）が自動実行されます。

```bash title="依存インストールと開発サーバー起動"
npm ci
npm run dev
```

開発サーバー起動後、ブラウザで `http://localhost:3000` にアクセスすると TxunOS が起動します。

> [!TIP]
> クリーンなチェックアウト環境では、`docs:build` によって生成済みドキュメントデータとランタイムが配置されてから `nuxt prepare` が型定義（`.nuxt/`）を生成する順序が重要です。ルート `postinstall` はこの順序を自動で保証します。

<a id="common-commands"></a>
## 主要コマンド一覧

| コマンド | 用途 |
|---|---|
| `npm run dev` | TxunOS 開発サーバー起動 |
| `npm run build` | ドキュメント生成 + TxunOS プロダクションビルド |
| `npm run preview` | ビルド成果物のローカルプレビュー |
| `npm run docs:build` | Markdown / TypeScript API / 検索インデックスの再生成 |
| `npm run docs:check` | 日英対照・リンク切れ・アンカー・API 抽出・サンプル型チェックの検証 |
| `npm run docs:site:dev` | 独立外部ドキュメントサイト（`sites/docs`）の開発サーバー起動 |
| `npm run docs:site:build` | ドキュメント生成 + 外部サイトの完全静的サイト生成（SSG） |
| `npm run lint` | ESLint 実行 |
| `npm run typecheck` | Nuxt TypeScript 型チェック |
| `npm run test:unit -- --run` | Vitest ユニットテスト実行 |
| `npm run test:nuxt -- --run` | Vitest Nuxt 統合テスト実行 |
| `npm run pack:workspaces` | 全ワークスペースの `npm pack --dry-run` 検証 |

<a id="github-pages-build"></a>
## GitHub Pages 用ビルド

サブパス（`/txun/`）配信の検証は以下のコマンドで行います。

```bash title="GitHub Pages プリセットビルドと index.html 検証"
NUXT_APP_BASE_URL=/txun/ npm run build -- --preset github_pages
node scripts/check-pages-index.mjs .output/public/index.html
```

外部ドキュメントサイトの Cloudflare Pages デプロイ手順は [テスト・CI・外部公開](./testing-ci.md#cloudflare-pages) を参照してください。

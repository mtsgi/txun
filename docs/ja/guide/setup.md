---
title: "環境構築とビルド"
description: "依存関係をインストールし、TxunOS とドキュメントサイトを実行・ビルドします。"
order: 20
---

# 環境構築とビルド

<a name="local"></a>

## ローカル環境

ルートのパッケージ設定の Volta に記載された Node と npm を使います。リポジトリルートでロック済み依存を導入し、Nuxt を起動します。Nuxt が表示するローカル URL を開いてください。localhost なら開発時に必要なセキュアコンテキスト向けブラウザ API を利用できます。

```bash
npm ci
npm run dev
```

<a name="builds"></a>

## ビルド成果物

通常ビルドはルートの `.output` に出力します。GitHub Pages 用ビルドは `/txun/` をベースとし、静的な index を検証します。独立ドキュメントサイトは `sites/docs/.output/public` に出力します（[運用ガイド](maintenance.md#deployment)）。

```bash
npm run build
NUXT_APP_BASE_URL=/txun/ npm run build -- --preset github_pages
node scripts/check-pages-index.mjs .output/public/index.html
npm run docs:build
npm run docs:verify:site
```

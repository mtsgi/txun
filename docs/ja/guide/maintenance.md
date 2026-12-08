---
title: "ドキュメントの運用と公開"
description: "日英原本と API を更新し、Cloudflare Pages に配信します。"
order: 70
---

# ドキュメントの運用と公開

<a name="authoring"></a>

## 原本の追加・翻訳

`docs/ja` と `docs/en` に同一パスの原本を追加します。`.md` を除いた相対パスが安定したページ ID です。YAML フロントマターに `title`、`description`、`order` を記載します。日英で明示アンカー名と順序を揃えます。`<a name="example"></a>` を見出しの前の独立行に配置し、他の Markdown は GitHub でも解決できる相対パスでリンクします。

<a name="generation"></a>

## API とサンプルを更新する

開発者向けエクスポートの追加・変更時は `packages/docs-engine/api-surface.mjs` の公開対象一覧を更新します。日英の参照ページに API マーカーを置き、使い方とエラーを各言語で説明します。型チェック対象サンプルは `docs/examples` の領域に置き、コードフェンスでサンプル ID を参照します。Nuxt を準備したワークスペースで次を実行します。

```bash
npm run docs:generate
npm run docs:verify
npm run pack:workspaces
```

<a name="deployment"></a>

## Cloudflare Pages

Cloudflare Pages にドキュメント専用プロジェクトを作り、GitHub の `mtsgi/txun` と接続します。本番ブランチを `main`、ルートディレクトリをリポジトリルートに指定します。リポジトリの Node/npm バージョンを使い、ビルドコマンドを `npm run docs:build`、出力先を `sites/docs/.output/public` にします。`NUXT_PUBLIC_DOCS_SITE_URL` に本番 HTTPS オリジンを指定し、必要ならカスタムドメインを接続します。canonical オリジンを指定しないプレビューは `CF_PAGES_URL` を使います。OS 本体は独立した GitHub Pages オリジンを使います。

ローカルでは `npm run docs:verify:site` で成果物を検査し、公開後に両言語の個別ページを直接開いて確認します。

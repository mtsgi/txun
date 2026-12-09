---
id: guide/conventions
title: 開発規約とドキュメント運用
description: TypeScript 規約、JSDoc、純粋関数分離、ドキュメント原本の追加・更新から再生成までのワークフローをまとめます。
section: guide
order: 9
keywords:
  - conventions
  - typescript
  - jsdoc
  - eslint
  - docs workflow
---

<a id="typescript-rules"></a>
## TypeScript & ESLint 規約

- `strict: true` および `noUncheckedIndexedAccess` を前提に実装し、配列インデックス参照には必ず `undefined` ガードを入れます。
- `any` は禁止です。型が不明な場合は `unknown` を用いて型ナローイングします。
- 型のみのインポートには必ず `import type` を使用します。
- export する関数と Pinia ストアアクションには戻り値型を明示し、日本語 JSDoc コメントを付与します。
- ESLint のスタイル設定は `commaDangle: 'never'`, `braceStyle: '1tbs'`、シングルクォート、セミコロンなしです。

<a id="pure-utils-separation"></a>
## 純粋ユーティリティの分離

`layers/core/app/utils/window-manager.ts` や `layers/core/app/utils/intent.ts` のように、ロジックを Vue / Nuxt 非依存の純粋関数へ切り出すことで、高速な Node ユニットテスト（`test/unit/`）で網羅的に検証できます。

<a id="docs-authoring-workflow"></a>
## ドキュメントの追加・更新ワークフロー

1. **原本を日英セットで編集する**:
   - `docs/ja/<section>/<slug>.md` と `docs/en/<section>/<slug>.md` を同一 `id`・同一 `order` で作成・更新します。
   - 日本語見出しの直前に `<a id="ascii-anchor"></a>` を置き、英語見出しのスラッグと一致させることで、GitHub・OS 内アプリ・外部サイトのすべてで安定したアンカーリンクを維持します。
2. **公開 API を追加・変更した場合**:
   - `docs/api-manifest.json` に公開シンボルを追加し、`docs/api-descriptions/ja.json`・`en.json` に日英説明を記載します。
3. **主要コード例を追加・変更した場合**:
   - `docs/examples/` にコンパイル可能な実コードを置き、`// #region <name>` で囲んで Markdown 側のフェンスに `sample="<name>"` を付与します。
4. **再生成と検証を実行する**:

```bash title="ドキュメント再生成と品質チェック"
npm run docs:generate
npm run docs:verify
```

> [!TIP]
> `npm run build`、`npm run docs:build`、および `@txun/developer-docs` の `prepack` はいずれも内部で `docs:generate` を実行するため、古い生成物が誤って配布されることを防ぎます。

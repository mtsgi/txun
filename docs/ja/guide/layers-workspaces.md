---
id: guide/layers-workspaces
title: Nuxt Layers / npm Workspaces
description: "@txun/core と独立アプリ Layer、内部生成基盤、外部サイトを npm Workspaces で分離管理する設計を解説します。"
section: guide
order: 3
keywords:
  - nuxt layers
  - npm workspaces
  - extends
  - monorepo
  - public assets
---

TxunOS は旧来の一括レイヤー（`layers/apps`）を廃止し、**`@txun/core` + 機能ごとの独立 Nuxt Layer** を npm Workspaces で管理しています。

<a id="workspace-layout"></a>
## ワークスペース構成

| パス | パッケージ名 | 公開区分 | 役割 |
|---|---|---|---|
| `layers/core/` | `@txun/core` | 公開（`public`） | デスクトップシェル、ウィンドウ管理、OPFS、Intent、共通ダイアログ |
| `layers/<app>/` | `@txun/<app>` | 公開（`public`） | 各ビルトインアプリの独立 Nuxt 4 Layer（`developer-docs` を含む） |
| `packages/docs-engine/` | `@txun/docs-engine` | 非公開（`private`） | ドキュメント生成・API 抽出・検証・共通ランタイムの単一ソース |
| `sites/docs/` | `@txun/docs-site` | 非公開（`private`） | Core 非依存の独立 Nuxt 4 SSG 外部ドキュメントサイト |

> [!WARNING]
> `packages/docs-engine/` と `sites/docs/` には必ず `"private": true` を設定し、`scripts/publish-workspaces.mjs` の公開対象に含めないでください。

<a id="layer-anatomy"></a>
## 独立 Nuxt 4 Layer の標準構造

Nuxt 4 Layer は `app/` を `srcDir` として扱います。

```text title="独立アプリ Layer の標準ディレクトリ"
layers/<app>/
├── package.json          # name: "@txun/<app>", files: ["app", "i18n", "nuxt.config.ts"]
├── LICENSE               # MIT ライセンスを個別同梱
├── README.md             # パッケージ利用手順
├── nuxt.config.ts        # $meta, components (prefix: 'Apps'), i18n
├── i18n/locales/
│   ├── ja.json
│   └── en.json
└── app/
    ├── components/apps/
    │   └── MyApp.vue
    └── plugins/
        └── register-my-app.ts
```

<a id="public-assets-merging"></a>
## `public/` マージと単独導入互換

Nuxt Layer 直下に `public/` ディレクトリを置くと、親ホストプロジェクトの `nitro.publicAssets` へ自動マージされます。`@txun/developer-docs` はこの仕組みを利用し、`public/developer-docs/` に生成済みデータ、`app/generated/engine/` に同期済みランタイムを同梱しているため、非公開の `@txun/docs-engine` に依存せず単独インストールできます。

```ts title="外部ホストプロジェクトでの最小導入例"
export default defineNuxtConfig({
  extends: [
    '@txun/core',
    '@txun/developer-docs'
  ]
})
```

詳しいパッケージ配布手順は [アプリ作成・登録・配布](./app-development.md#packaging-and-distribution) を参照してください。

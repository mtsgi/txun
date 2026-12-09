---
id: cookbook/minimal-app
title: 最小アプリの作成
description: 独立 Nuxt Layer として動作する最小限の TxunOS アプリを作成・登録する完全レシピです。
section: cookbook
order: 1
keywords:
  - cookbook
  - minimal app
  - registerApp
  - layer
  - 最小アプリ
---

<a id="registration"></a>
## 1. 登録プラグインの作成

`layers/hello-notes/app/plugins/register-hello-notes.ts` を配置し、`useDesktopStore().registerApp()` でランチャーへ登録します。

```ts title="layers/hello-notes/app/plugins/register-hello-notes.ts" sample="register-minimal-app"
export default defineNuxtPlugin(() => {
  const store = useDesktopStore()

  store.registerApp({
    id: 'hello-notes',
    name: 'Hello Notes',
    nameKey: 'apps.helloNotes.name',
    icon: 'i-lucide-notebook-pen',
    color: 'emerald',
    component: 'AppsHelloNotesApp',
    defaultWidth: 680,
    defaultHeight: 480,
    category: 'utility'
  })
})
```

<a id="component"></a>
## 2. アプリコンポーネントと i18n

`app/components/apps/HelloNotesApp.vue` は `windowId: string` を受け取り、Nuxt UI コンポーネントとコンテナクエリで構成します。コンポーネントの全体例は [多言語・レスポンシブ実装](./i18n-responsive.md#responsive-component) を参照してください。

<a id="wire-layer"></a>
## 3. ワークスペースとホストへの接続

ルート `package.json` の `workspaces` に `"layers/hello-notes"`、ルート `nuxt.config.ts` の `extends` に `'layers/hello-notes'` を追加して起動するとランチャーに表示されます。詳細は [アプリ作成・登録・配布ガイド](../guide/app-development.md#create-layer) を参照してください。

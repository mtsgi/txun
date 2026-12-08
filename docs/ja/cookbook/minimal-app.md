---
title: "最小アプリ Layer"
description: "メモアプリを登録し、コンポーネントを作ってホストで有効にします。"
order: 200
---

# 最小アプリ Layer

<a name="config"></a>

## Layer の設定

Layer ルートに設定を置き、ホストの `extends` に Layer を追加します。

```ts docs/examples/nuxt.config.ts sample=layer
import { defineNuxtConfig } from 'nuxt/config'

export default defineNuxtConfig({
  $meta: { name: 'txun-notes-example' },
  components: [{ path: './components/apps', prefix: 'Apps', global: true }]
})
```

<a name="register"></a>

## アプリの登録

このプラグインを `app/plugins/register-notes.ts` に配置します。

```ts docs/examples/register-notes.ts sample=register
export default defineNuxtPlugin(() => {
  useDesktopStore().registerApp({
    id: 'example-notes',
    name: 'Example Notes',
    nameKey: 'apps.exampleNotes.name',
    icon: 'i-lucide-notebook-pen',
    component: 'AppsExampleNotesApp',
    defaultWidth: 620,
    defaultHeight: 420,
    multiInstance: false,
    intents: [{ actions: ['open'], kind: 'text', window: 'reuse' }]
  })
})
```

<a name="component"></a>

## コンポーネントの実装

`app/components/apps/ExampleNotesApp.vue` でウィンドウ ID を受け取り、アプリ固有の状態を使って UI を実装します。[ロケールメッセージ](i18n.md)も用意します。

```ts docs/examples/ExampleNotesApp.vue sample=window
const { windowId } = defineProps<{ windowId: string }>()
const { t } = useI18n()
const note = ref('')
```

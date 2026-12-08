---
title: "Minimal app layer"
description: "Register a simple notes app, create its component and enable a host layer."
order: 200
---

# Minimal app layer

<a name="config"></a>

## Configure the layer

Place this configuration in the layer root and add that layer to the host's `extends`.

```ts docs/examples/nuxt.config.ts sample=layer
import { defineNuxtConfig } from 'nuxt/config'

export default defineNuxtConfig({
  $meta: { name: 'txun-notes-example' },
  components: [{ path: './components/apps', prefix: 'Apps', global: true }]
})
```

<a name="register"></a>

## Register the app

Put this plugin in `app/plugins/register-notes.ts`.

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

## Implement the component

In `app/components/apps/ExampleNotesApp.vue`, accept the window ID, then build the app UI around the local state. [Set up the locale messages](i18n.md).

```ts docs/examples/ExampleNotesApp.vue sample=window
const { windowId } = defineProps<{ windowId: string }>()
const { t } = useI18n()
const note = ref('')
```

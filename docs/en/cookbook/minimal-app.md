---
id: cookbook/minimal-app
title: Building a Minimal App
description: Complete recipe for creating and registering a standalone TxunOS Nuxt 4 app layer.
section: cookbook
order: 1
keywords:
  - cookbook
  - minimal app
  - registerApp
  - layer
---

<a id="registration"></a>
## 1. Register the App Plugin

Create `layers/hello-notes/app/plugins/register-hello-notes.ts` and call `useDesktopStore().registerApp()`:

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
## 2. App Component & i18n

Place `HelloNotesApp.vue` directly under `app/components/apps/`, accepting `windowId: string` and using Nuxt UI plus `@container` rules. See [Multilingual & Responsive UI](./i18n-responsive.md#responsive-component) for the full verified component example.

<a id="wire-layer"></a>
## 3. Connect to Workspaces & Host

Add `"layers/hello-notes"` to root `package.json` `workspaces` and `'layers/hello-notes'` to root `nuxt.config.ts` `extends`. For packaging and distribution details, see [App Creation, Registration & Distribution](../guide/app-development.md#create-layer).

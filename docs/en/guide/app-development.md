---
id: guide/app-development
title: App Creation, Registration & Distribution
description: Step-by-step guide to creating an independent TxunOS app layer, registering it with Core, declaring Intents, and packaging for npm.
section: guide
order: 5
keywords:
  - app development
  - registerApp
  - npm pack
  - publish
  - dist-tag
---

<a id="create-layer"></a>
## 1. Create the Layer Directory

Create `layers/<app-name>/`, add it to root `package.json` `workspaces`, and include it in root `nuxt.config.ts` `extends`. Place the entry app component directly under `app/components/apps/` and accept `windowId: string` as a prop.

<a id="register-app"></a>
## 2. Register the App Plugin

Create `app/plugins/register-<app>.ts` and call `useDesktopStore().registerApp()`:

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

- `component` must match the auto-imported global name (`prefix: 'Apps'` + filename).
- `nameKey` must use the `apps.<appName>.name` i18n namespace.
- Declare `intents` with [`IntentRule`](../api/intent.md#url-patterns) entries to receive files, text, or custom URLs.

<a id="layer-nuxt-config"></a>
## 3. Configure `nuxt.config.ts`

```ts title="layers/hello-notes/nuxt.config.ts"
export default defineNuxtConfig({
  $meta: {
    name: 'txunos-hello-notes',
    version: '1.0.0',
    description: 'TxunOS Built-in App Layer - hello-notes'
  },
  components: [
    {
      path: './components/apps',
      global: true,
      prefix: 'Apps'
    }
  ],
  i18n: {
    locales: [
      { code: 'ja', file: 'ja.json', name: '日本語' },
      { code: 'en', file: 'en.json', name: 'English' }
    ]
  }
})
```

<a id="packaging-and-distribution"></a>
## 4. Packaging & Distribution Checks

Every publishable `@txun/<app>` package must include:

- `package.json` with `files` listing `app`, `i18n`, `nuxt.config.ts` (and `public` if static layer assets exist)
- Local `LICENSE` (MIT) and `README.md`
- `peerDependencies` limited to public packages (`@txun/core`, `@nuxt/ui`, `@nuxtjs/i18n`, `nuxt`)

```bash title="Pre-publish verification gate"
npm run lint
npm run typecheck
npm run test:unit -- --run
npm run test:nuxt -- --run
npm run pack:workspaces
```

> [!NOTE]
> When bumping an existing published package version, update `package.json` `version`, `nuxt.config.ts` `$meta.version`, and dependent `peerDependencies` together. Stable versions use `latest`; pre-releases use `next`.

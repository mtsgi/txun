---
id: guide/layers-workspaces
title: Nuxt Layers / npm Workspaces
description: How TxunOS organizes @txun/core, independent app layers, the private docs engine, and the standalone docs site with npm Workspaces.
section: guide
order: 3
keywords:
  - nuxt layers
  - npm workspaces
  - extends
  - monorepo
  - public assets
---

TxunOS replaced the legacy monolithic `layers/apps` directory with **`@txun/core` plus independent Nuxt 4 Layers** managed via npm Workspaces.

<a id="workspace-layout"></a>
## Workspace Layout

| Path | Package Name | Visibility | Responsibility |
|---|---|---|---|
| `layers/core/` | `@txun/core` | `public` | Desktop shell, window manager, OPFS, Intent broker, shared dialogs |
| `layers/<app>/` | `@txun/<app>` | `public` | Independent built-in app Nuxt 4 Layers (including `developer-docs`) |
| `packages/docs-engine/` | `@txun/docs-engine` | `private` | Single-source docs generator, API extractor, validator, and shared runtime |
| `sites/docs/` | `@txun/docs-site` | `private` | Standalone Nuxt 4 SSG external docs site with zero `@txun/core` dependency |

> [!WARNING]
> Always keep `"private": true` on `packages/docs-engine/` and `sites/docs/`, and never add them to `scripts/publish-workspaces.mjs`.

<a id="layer-anatomy"></a>
## Standard Nuxt 4 Layer Layout

Every Nuxt 4 layer uses `app/` as its `srcDir`:

```text title="Independent app layer directory structure"
layers/<app>/
├── package.json          # name: "@txun/<app>", files: ["app", "i18n", "nuxt.config.ts"]
├── LICENSE               # Bundled MIT license
├── README.md             # Package usage instructions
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
## Layer `public/` Merging & Standalone Installation

Nuxt 4 automatically merges each extended layer's `public/` directory into the host's static public assets. `@txun/developer-docs` bundles its generated docs bundle under `public/developer-docs/` and synced runtime under `app/generated/engine/`, allowing external hosts to install it standalone with zero dependency on the private `@txun/docs-engine` package:

```ts title="Minimal external host setup"
export default defineNuxtConfig({
  extends: [
    '@txun/core',
    '@txun/developer-docs'
  ]
})
```

See [App Creation, Registration & Distribution](./app-development.md#packaging-and-distribution) for packaging and release checks.

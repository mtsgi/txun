---
id: guide/architecture
title: Architecture
description: Deep dive into the Core desktop shell, Pinia single source of truth, OPFS file system, Intent broker, and isolated offline caching.
section: guide
order: 4
keywords:
  - architecture
  - pinia
  - opfs
  - intent
  - service worker
  - offline
---

<a id="core-shell"></a>
## Desktop Shell & Window Management

[`DesktopShell`](../api/components.md#desktop-shell) is the root shell of TxunOS. App layers dynamically register themselves via `useDesktopStore().registerApp()`, declaring a globally auto-imported component name (`Apps*`). Opening an app mounts `<component :is="app.component" :window-id="win.id" />` inside [`DesktopAppWindow`](../api/components.md#app-window).

- [`useDesktopStore`](../api/window-manager.md#desktop-store) is the single source of truth for windows, apps, virtual desktops, appearance, and shortcuts.
- Side effects (Nuxt UI color mode and `useI18n` locale synchronization) live in [`useWindowManager`](../api/window-manager.md#window-manager-composable).
- Core stores are re-exported from `layers/core/app/composables/stores.ts` with `pinia.storesDirs: []` in root `nuxt.config.ts` to maintain identical auto-import names across `@pinia/nuxt` 0.11.x and 1.x.

<a id="filesystem-and-storage"></a>
## File System (OPFS) & Persistence

TxunOS separates structured preferences from user files:

1. **OS desktop state**: [`useDesktopStorage`](../api/devices-storage.md#desktop-storage) backed by IndexedDB (`txunos` / `desktop` object store).
2. **User files & external directories**: [`useFileSystem`](../api/filesystem.md#fileref-model) combining built-in OPFS drives with File System Access API mounts. Every file operation addresses targets explicitly via `FileRef` (`{ mountId, path }`) and serializes mutations with Web Locks.

<a id="intent-broker"></a>
## Intent Broker & Generic URL Routing

Inter-app invocation is decoupled through the [Intent System](../api/intent.md#url-patterns):

- Callers invoke `useIntent(windowId).dispatchIntent({ action, items })`.
- Pure utilities in `layers/core/app/utils/intent.ts` resolve candidates by specificity (filename > extension / URL path > URL host > URL scheme / MIME > generic kind) and priority.
- Receivers attach per-window FIFO handlers with [`useAppIntent`](../api/intent.md#receiving-intents), receiving an `AbortSignal` automatically aborted when the window closes.

<a id="offline-and-sw"></a>
## Service Worker & Developer Docs Cache Isolation

The OS shell Service Worker (`public/sw.js`) caches the app shell and `/_nuxt/` bundles per registration scope (`txunos:<encodedScope>:v2`). Developer Docs fetches its extensionless assets outside that cache, verifies the byte count and SHA-256, and replaces its complete bilingual bundle using a private OPFS file and an atomic IndexedDB pointer per base path.

> [!IMPORTANT]
> The **Offline Ready** badge is displayed only after Developer Docs verifies both (1) complete atomic commit of all documentation assets and (2) an active Service Worker with the app shell HTML and required JS/CSS bundles persisted in Cache Storage. In standalone layer hosts without a Service Worker, Developer Docs works smoothly in **Online mode** without falsely claiming offline readiness.

[useAppStorage](./gallery.md#contract) isolates application data and caches. For Browser's double-nested opaque sandbox and standalone Web App registration, see [Local Web Development](./local-web-development.md#overview) and [Web App Registration and Execution](./web-apps.md#overview).

---
id: api/overview
title: API Reference Overview
description: Public API selection criteria, auto-import vs explicit subpath imports, and module index for @txun/core.
section: api
order: 1
keywords:
  - api reference
  - public api
  - auto-import
  - exports
  - "@txun/core"
---

<a id="api-surface"></a>
## Public API Selection Policy

TxunOS generates its API reference from an explicit public allowlist in `docs/api-manifest.json`, extracting live TypeScript signatures, TSDoc metadata, and Vue SFC contracts from `layers/core/app/`.

- Coverage extends beyond raw `package.json` `exports` to include developer-facing composables, Pinia stores, public interfaces/types, shared Vue components, Intent APIs, and pure utilities.
- Internal storage helpers and low-level queue internals are intentionally excluded.

> [!NOTE]
> Inclusion in this reference documents the current recommended developer surface and does not imply an indefinite backwards-compatibility guarantee.

<a id="import-styles"></a>
## Auto-Imports vs Explicit Subpath Imports

Inside a Nuxt application extending `@txun/core`, composables, Pinia stores, and primary types are auto-imported. When authoring pure TypeScript utilities or unit tests, you can also import explicitly via `@txun/core/*` subpath exports:

```ts title="Explicit subpath imports"
import type { IntentRule, IntentUrlCondition } from '@txun/core/intent'
import type { FileRef } from '@txun/core/stores/filesystem'
```

<a id="module-index"></a>
## API Module Index

- [Window Manager & Virtual Desktop](./window-manager.md#window-manager-composable) — `useWindowManager`, `useVirtualDesktop`, `useDesktopStore`, `useShortcuts`, pure geometry utils
- [File System, OPFS & FileRef](./filesystem.md#fileref-model) — `useFileSystem`, `useFileSystemStore`, `FileRef`, path & error utilities
- [Intent System](./intent.md#url-patterns) — `useIntent`, `useAppIntent`, `useIntentStore`, `IntentRule`, `IntentUrlCondition`
- [Dialogs](./dialogs.md#window-dialog) — `useWindowDialog`, `useFileDialog`, dialog stores & option types
- [Notifications & Clipboard](./notifications-clipboard.md#notifications) — `useDesktopNotification`, `useClipboard`, `useClipboardStore`
- [Devices & State Persistence](./devices-storage.md#desktop-storage) — `useAppStorage`, `resetStorageScope`, `registerStorageStopHook`, `useDeviceStore`, `useCameraStore`, `usePwaInstall`
- [Shared Components](./components.md#desktop-shell) — `DesktopShell`, `DesktopAppWindow`, `DesktopWindowDialog`, `DesktopFileDialog`, `DesktopIntentChooser`, and more
- [Browser Runtime API](./browser-runtime.md#overview) — `window.txun` (`TxunRuntimeApi`, `TxunLocationInfo`, `TxunStorageBridge`, `TxunFilesBridge`)

# @txun/core

Core desktop shell layer for TxunOS (Nuxt 4).

## Install

```bash
npm install @txun/core
```

## Usage

```ts
export default defineNuxtConfig({
  extends: ['@txun/core']
})
```

## What This Layer Provides

- Desktop shell components and window management UI
- Pinia desktop store (`useDesktopStore`)
- Core composables for launcher, spotlight, storage, and window control
- File System store/composable (`useFileSystemStore`, `useFileSystem`)
- Core i18n locale resources (`core.desktop.*`)

## Window dialogs

Use the Nuxt auto-import `useWindowDialog(windowId)` from an app to open a prompt, confirmation, or message dialog.

```ts
const dialogs = useWindowDialog(props.windowId)
const name = await dialogs.prompt({
  title: 'Rename',
  inputLabel: 'Name',
  initialValue: currentName,
  validate: value => value.includes('/') ? 'Enter a name without a slash.' : undefined
})
```

Use `useFileDialog(props.windowId)` for `openFile()`, `openFiles()`, `openDirectory()`, and `saveFile()`.
The picker returns drive-aware references. For saving, pass the returned `file` and `overwrite` fields to the file system when writing.


Each request keeps its owner and is displayed in arrival order. Closing the owner cancels its displayed and queued requests. Cancellation resolves a prompt with `null`, a confirmation with `false`, and an alert with no value. Omit the window ID for a desktop-wide request, or pass `windowId` with a request to override the default owner. Prompts require a non-blank value by default, and confirmations accept `destructive: true` for the danger style.

## Close guards, preview, and conditional writes

Register `useWindowCloseGuard(windowId, guard)` in app setup and await the close result. Use `useWindowDialog(windowId).choose()` for named actions, `IsolatedHtmlPreview` for sandboxed document snapshots, and `expectedVersion` to compare a file version before writing.

See the [English API](../../docs/en/api/window-manager.md) and [Japanese API](../../docs/ja/api/window-manager.md).

## Intents

Declare the actions and data your Layer receives in `registerApp({ …, intents })`.
Each rule specifies its action list, data kind, optional file formats and priority,
window policy, and batch support.

```ts
const { dispatchIntent } = useIntent(props.windowId)
const result = await dispatchIntent({
  action: 'open',
  items: [{ kind: 'file', ref: { mountId, path } }]
})
```

Register the same receiver for new and existing windows with
`useAppIntent(props.windowId, (intent, signal) => { … })`. The signal is
aborted when the receiving window closes. The dispatch result reports handoff
per input item. App-specific work, including file changes, stays with the receiver.

## Exports

- `@txun/core/intent`
- `@txun/core/composables/useIntent`
- `@txun/core/composables/useAppIntent`
- `@txun/core/composables/useWindowDialog`
- `@txun/core/composables/useFileDialog`
- `@txun/core/stores/desktop`
- `@txun/core/stores/filesystem`
- `@txun/core/app-reset`
- `@txun/core/reset-gate`

## Dynamic Apps & Taskbar Pinning

`useDesktopStore()` supports runtime-registered dynamic apps (`origin: 'dynamic'`, `appType: 'web-app'`) via `registerApp(meta, { replace: true })` and `unregisterApp(id)`, while protecting built-in apps from collision or removal. `pinnedAppIds` is the single source of truth for Taskbar pinning (`pinAppToTaskbar` / `unpinAppFromTaskbar`). Apps can declare `AppStorageDescriptor` on `AppMeta.storage` and coordinate shared-scope resets with `resetStorageScope()` and `registerStorageStopHook()` without depending on `@txun/browser`.

## Peer Dependencies

- nuxt ^4.4.2
- @nuxt/ui ^4.6.1
- @nuxtjs/i18n ^10.3.0
- @pinia/nuxt ^0.11.3 with Pinia ^3.0.4, or @pinia/nuxt ^1.0.3 with Pinia ^4.1.0

## License

MIT

## App storage

Use `useAppStorage(appId, area)` for private data or cache. Use `useThumbnail()` with an AbortSignal for bounded, shared previews. AppMeta accepts localized descriptions, package identity and project links. Keep OS state and drive files separate.

[更新前の注意事項](../../docs/ja/guide/gallery.md#upgrade) · [Upgrade notice](../../docs/en/guide/gallery.md#upgrade) · [Web Apps](../../docs/en/guide/web-apps.md#overview)

Keep the original storage handle for each async operation. On AbortError discard obsolete results. Use onStorageClear to cancel pending work and reset runtime state. Preview workers share an estimated 160 MiB decode budget. The fallback processes one image of at most 2 MP and 4 MiB.

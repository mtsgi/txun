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

## Peer Dependencies

- nuxt ^4.4.2
- @nuxt/ui ^4.6.1
- @nuxtjs/i18n ^10.3.0
- @pinia/nuxt ^0.11.3 with Pinia ^3.0.4, or @pinia/nuxt ^1.0.3 with Pinia ^4.1.0

## License

MIT

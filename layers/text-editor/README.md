# @txun/text-editor

TxunOS built-in Text Editor app layer for Nuxt 4.

## Install

```bash
npm install @txun/core @txun/text-editor
```

## Usage

```ts
export default defineNuxtConfig({
  extends: ['@txun/core', '@txun/text-editor']
})
```

## What This Layer Provides

- App component: `app/components/apps/TextEditor.vue`
- App registration plugin: `app/plugins/register-text-editor.ts`
- Locale files: `i18n/locales/ja.json`, `i18n/locales/en.json`

## Editing, previews, and recovery

CodeMirror and its languages and previews load on demand. Views of the same file share editing and history. Manual saves write files and separate IndexedDB checkpoints recover the workspace, including each view’s scroll position. Markdown URL links are opened by registered Intent handlers, including custom URL schemes.

See the [English guide](../../docs/en/guide/text-editor.md) and [Japanese guide](../../docs/ja/guide/text-editor.md).

## Peer Dependencies

- @txun/core ^1.0.0
- nuxt ^4.4.2
- @nuxt/ui ^4.6.1
- @nuxtjs/i18n ^10.3.0

## License

MIT

## App storage

Preferences and recovery checkpoints use the text-editor data namespace. Save drafts before upgrading. Clearing app data removes checkpoints after the close guards approve.

[更新前の注意事項](../../docs/ja/guide/gallery.md#upgrade) · [Upgrade notice](../../docs/en/guide/gallery.md#upgrade)

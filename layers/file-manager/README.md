# @txun/file-manager

TxunOS built-in File Manager app layer for Nuxt 4.

## Install

```bash
npm install @txun/core @txun/file-manager
```

## Usage

```ts
export default defineNuxtConfig({
  extends: ['@txun/core', '@txun/file-manager']
})
```

## What This Layer Provides

- App component: `app/components/apps/FileManager.vue`
- App registration plugin: `app/plugins/register-file-manager.ts`
- Locale files: `i18n/locales/ja.json`, `i18n/locales/en.json`
- Shared filesystem operations via `@txun/core` FileSystem store/composable

## Drives

Files opens the built-in TxunOS drive on browsers with OPFS support. Use the sidebar or Settings → File System to manage internal drives and mount external folders when the browser supports the directory picker. The sidebar changes the location of the current tab.

Use the transfer menu to import files or a folder, paste files across drives, or export the current selection. Files can also be dropped onto the listing. A single file downloads directly, and folders or multiple items download as a ZIP. ZIP export uses temporary OPFS space. The resizable sidebar uses the splitter introduced in Nuxt UI 4.13.1.

## Peer Dependencies

- @txun/core ^1.0.0
- nuxt ^4.4.2
- @nuxt/ui ^4.6.1
- @nuxtjs/i18n ^10.3.0

## License

MIT

## App storage

Grid and list views use virtual rows and shared thumbnails. Toggle previews in sort options. Favorites and the preview setting belong to file-manager data.

[更新前の注意事項](../../docs/ja/guide/gallery.md#upgrade) · [Upgrade notice](../../docs/en/guide/gallery.md#upgrade)

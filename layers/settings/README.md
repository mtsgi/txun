# @txun/settings

TxunOS built-in Settings app layer for Nuxt 4.

## Install

```bash
npm install @txun/core @txun/settings
```

## Usage

```ts
export default defineNuxtConfig({
  extends: ['@txun/core', '@txun/settings']
})
```

## What This Layer Provides

- App component: `app/components/apps/SettingsApp.vue`
- App registration plugin: `app/plugins/register-settings.ts`
- Locale files: `i18n/locales/ja.json`, `i18n/locales/en.json`

## Peer Dependencies

- @txun/core ^1.0.0
- nuxt ^4.4.2
- @nuxt/ui ^4.6.1
- @nuxtjs/i18n ^10.3.0

## License

MIT

## App storage & Dynamic Web Apps

Settings → Apps manages both standard built-in apps and dynamically registered apps (such as TxunOS Web Apps) strictly through `@txun/core`'s `AppMeta.storage` contract (`AppStorageDescriptor`) without depending on `@txun/browser`.

- Distinguishes Standard Apps and Web Apps with filters, badges, four-state permissions (`allowed`, `blocked`, `unavailable`, `host-required`), and Taskbar pin toggles (`pinnedAppIds`).
- Deduplicates shared storage by `storageKey` so Browser and standalone Web Apps are never double-counted, and lists extra scopes (unregistered local sites and site data retained after unregistration).
- Guarded unregistration closes running Web App windows, offers keep-vs-delete for shared site data, and never deletes original local files on drives.

[更新前の注意事項](../../docs/ja/guide/gallery.md#upgrade) · [Upgrade notice](../../docs/en/guide/gallery.md#upgrade) · [Web Apps](../../docs/en/guide/web-apps.md#settings-management)

Data deletion requires Web Locks, BroadcastChannel and localStorage. The per-app and shared-scope gates block launches across tabs during deletion. If the owner exits, the next lock holder checks the committed generation before reopening the app. Clearing Gallery cache preserves classifications.

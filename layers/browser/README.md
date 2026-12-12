# @txun/browser

TxunOS built-in Browser app layer for Nuxt 4.

## Install

```bash
npm install @txun/core @txun/browser
```

## Usage

```ts
export default defineNuxtConfig({
  extends: ['@txun/core', '@txun/browser']
})
```

## What This Layer Provides

- App component: `app/components/apps/BrowserApp.vue`
- App registration plugin: `app/plugins/register-browser.ts`
- Locale files: `i18n/locales/ja.json`, `i18n/locales/en.json`

## Local HTML preview

Local files run in nested opaque-origin sandboxed frames. The preview allows inline
CSS and JavaScript. Its CSP restricts external resources, HTTP connections and
navigation, and the sandbox restricts access to TxunOS, OPFS and browser storage.

A bootstrap script disables the standard and legacy `RTCPeerConnection` globals
in the initial preview window. Chromium 156 reports the draft CSP
`webrtc 'block'` directive as unrecognized. Firefox 153 still sent ICE STUN
and TURN traffic with the directive present. The JavaScript guard applies to
the initial preview window. Separate scripting contexts may expose their own
WebRTC APIs, so the sandbox and CSP provide the browser-level boundary.
Normal URL tabs use their existing browsing policy.

## Peer Dependencies

- @txun/core ^1.0.0
- nuxt ^4.4.2
- @nuxt/ui ^4.6.1
- @nuxtjs/i18n ^10.3.0

## License

MIT

## App storage

Bookmarks and browser preferences share the browser data namespace across launches.

[更新前の注意事項](../../docs/ja/guide/gallery.md#upgrade) · [Upgrade notice](../../docs/en/guide/gallery.md#upgrade)

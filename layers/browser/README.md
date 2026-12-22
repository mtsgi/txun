# @txun/browser

TxunOS built-in Browser, local website runtime, and standalone Web App layer for Nuxt 4.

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

- Integrated Browser window (`app/components/apps/BrowserApp.vue`) with omnibox, multi-tab management, multi-window tab transfer, session restore with lazy-loading background tabs, integrated home, history, downloads, DevTools, and per-site settings
- Standalone Web App window (`app/components/apps/BrowserWebApp.vue`) registered dynamically via `@txun/core`
- Double-nested opaque-origin virtual HTTP engine (`app/runtime/`) using `parse5`, `acorn`, `postcss`, and `postcss-value-parser` over authenticated `MessageChannel` RPC (zero browser DOM or network requests during HTML parsing)
- Dedicated `window.txun` runtime bridge (`location`, `storage` with atomic 2 MiB/key & 16 MiB/site & 1,000-key quotas, `files`) for local websites
- Conflict-safe streaming downloads (`ReadableStream` -> Core FS with automatic numbered renaming by default)
- Locale files: `i18n/locales/ja.json`, `i18n/locales/en.json`

## Security & Isolation Model

- **Local websites**: Parent HTML transformation runs via pure-JS `parse5` (zero speculative network requests), stripping resource hints, nested iframe/plugin sources, and unpermitted external URLs before constructing double-nested `<iframe sandbox="allow-scripts" srcdoc>` opaque-origin frames with matching strict CSP (`default-src 'none'`, `frame-src 'none'`, `worker-src 'none'`, `object-src 'none'`, `form-action 'none'`, `base-uri 'none'`). Trusted bootstrap executes before user `<head>` / `<body>` markup. External requests are blocked by default and require explicit exact-origin allowlisting. `RTCPeerConnection` globals are disabled in the initial window. When JavaScript is disabled for a site, scripts and inline handlers are stripped and the frame runs under `script-src 'none'`.
- **External websites**: Run inside `<iframe sandbox="allow-scripts allow-forms">` without `allow-same-origin`, `allow-popups`, `allow-top-navigation`, or `allow-downloads` so HTTP redirects, links, forms, and scripts cannot escalate to the TxunOS host origin. Browser never redirects to the host browser, spawns escaping popups, or proxies around embedding restrictions.
- **Single-HTML fallback**: When virtual delivery cannot run (or fallback mode is preferred), Browser falls back to `@txun/core`'s verified `IsolatedHtmlPreview`. If sandbox isolation cannot be verified, execution is refused.

## Dependencies

- `acorn` (`^8.18.0`) — ES Module static/dynamic import and `import.meta.url` AST rewriting
- `parse5` (`8.1.1`) — Zero-network pure-JS WHATWG HTML5 AST parsing & serialization
- `postcss` (`^8.5.34`) & `postcss-value-parser` (`^4.2.0`) — CSS `@import` and `url(...)` rewriting

## Peer Dependencies

- `@txun/core` `^1.0.0`
- `nuxt` `^4.4.2`
- `@nuxt/ui` `^4.6.1`
- `@nuxtjs/i18n` `^10.3.0`

## App Storage & Documentation

Bookmarks, browsing history, preferences, registered local projects, site permissions, and Web App records are stored in `useAppStorage('browser', 'data')`. Local site persistent data (`window.txun.storage`) is stored per normalized `siteId` in `useAppStorage('browser-site:<hash>', 'data')` (atomic 2 MiB/key, 16 MiB/site total, 1,000-key quota via Web Locks), shared between Browser and standalone Web Apps without double-counting, and always preserves original source files on drives.

- [ローカル Web 開発](../../docs/ja/guide/local-web-development.md) · [Local Web Development](../../docs/en/guide/local-web-development.md)
- [Web アプリの登録と実行](../../docs/ja/guide/web-apps.md) · [Web App Registration and Execution](../../docs/en/guide/web-apps.md)
- [Browser ランタイム API](../../docs/ja/api/browser-runtime.md) · [Browser Runtime API](../../docs/en/api/browser-runtime.md)
- [ローカル Web アプリを作る](../../docs/ja/cookbook/local-web-app.md) · [Building a Local Web App](../../docs/en/cookbook/local-web-app.md)

## License

MIT

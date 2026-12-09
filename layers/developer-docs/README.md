# @txun/developer-docs

Independent Nuxt 4 app layer providing the built-in **TxunOS Developer Docs** app.

## Installation

```bash
npm install @txun/core @txun/developer-docs
```

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  extends: [
    '@txun/core',
    '@txun/developer-docs'
  ]
})
```

## Features

- Bilingual (Japanese / English) Guide, Auto-generated TypeScript/TSDoc API Reference, and Cookbook
- Responsive 3-column desktop/mobile reader using CSS container queries (`@container`)
- Client-side full-text search with Japanese, fuzzy matching, and direct heading jumps
- Generic Intent integration via `open` / `view` actions for `txun://docs/<page-id>#<anchor>`
- First-launch atomic offline bundle download (verifies active Service Worker + app shell & JS/CSS cache before displaying offline-ready status; operates cleanly in online mode when no Service Worker is registered)
- Self-contained generated documentation assets bundled under `public/developer-docs/`

## License

[MIT](./LICENSE)

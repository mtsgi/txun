---
id: guide/testing-ci
title: Testing, CI & External Deployment
description: Vitest unit and Nuxt integration projects, docs validation checks, GitHub Actions, and independent Cloudflare Pages setup for sites/docs.
section: guide
order: 8
keywords:
  - vitest
  - ci
  - github actions
  - cloudflare pages
  - docs check
  - testing
---

<a id="commands"></a>
## Test Projects & Verification Commands

TxunOS configures two Vitest projects in `vitest.config.ts`:

- **Unit tests (`test/unit/`)**: `environment: 'node'` (opt in to DOM with `// @vitest-environment happy-dom`). Covers pure geometry/Intent logic, Service Worker, and the docs engine (rendering, API extraction, search, offline sync).
- **Nuxt integration tests (`test/nuxt/`)**: `@nuxt/test-utils` (`environment: 'nuxt'` + `happy-dom`). Covers composables, mounted Vue components, layer registration, and Intent window delivery.

```bash title="Full verification command suite"
npm run docs:build
npm run docs:check
npm run lint
npm run typecheck
npm run test:unit -- --run
npm run test:nuxt -- --run
npm run build
npm run docs:site:build
npm run pack:workspaces
```

<a id="docs-validation"></a>
## Documentation CI Checks (`npm run docs:check`)

`npm run docs:check` exits non-zero and fails CI on any of the following:

1. Missing Japanese/English page ID parity or duplicate page IDs
2. Broken relative `.md` file links, unknown page IDs, or anchors that do not resolve on GitHub or in rendered HTML
3. Failed extraction or missing bilingual descriptions for any symbol listed in `docs/api-manifest.json`
4. TypeScript / Vue compilation errors in `docs/examples/` (`vue-tsc --noEmit`) or drift between verified snippets and Markdown `sample="..."` fences
5. Stale generated artifacts or out-of-sync runtime files in `layers/developer-docs/`

<a id="cloudflare-pages"></a>
## Independent Cloudflare Pages Deployment

The external site (`sites/docs/`) builds independently from the OS GitHub Pages deployment, ships no Service Worker, and runs on its own origin so caches never interfere.

| Cloudflare Pages Setting | Value |
|---|---|
| Repository | `mtsgi/txun` (Git integration) |
| Production branch | `main` |
| Root directory | `/` (monorepo root so `docs/` and `layers/core/` are accessible) |
| Build command | `npm run docs:site:build` |
| Build output directory | `sites/docs/.output/public` |
| Environment variable `NODE_VERSION` | `24` (or `22`) |
| Environment variable `NUXT_PUBLIC_DOCS_SITE_URL` | Deployed origin URL (e.g., `https://docs.txun.example`) for canonical links & `sitemap.xml` |

Preview the static build locally:

```bash title="Static site build and local preview"
npm run docs:site:build
npx --yes serve sites/docs/.output/public
```

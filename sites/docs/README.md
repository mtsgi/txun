# TxunOS External Developer Docs Site (`sites/docs`)

Standalone Nuxt 4 + Nuxt UI static documentation site (`@txun/docs-site`, `private: true`).
This site has **zero dependency on `@txun/core`** and ships **no Service Worker**, so it deploys cleanly on its own origin independently from the TxunOS OS GitHub Pages deployment.

## Local Development & Static Build

Run from the monorepo root:

```bash
# Development server (http://localhost:3001)
npm run docs:generate
npm run dev --workspace @txun/docs-site

# Static Site Generation (SSG)
npm run docs:build

# Preview generated static output locally
npx --yes serve sites/docs/.output/public
```

## Cloudflare Pages Deployment Setup

Configure a dedicated Cloudflare Pages project connected to the `mtsgi/txun` Git repository:

| Setting | Value |
|---|---|
| **Framework preset** | None (custom Nuxt 4 monorepo command) |
| **Root directory** | `/` (repository root so `docs/`, `packages/docs-engine/`, and `layers/core/` are available) |
| **Production branch** | `main` |
| **Build command** | `npm run docs:build` |
| **Build output directory** | `sites/docs/.output/public` |
| **Environment variable: `NODE_VERSION`** | `24` (or `22`) |
| **Environment variable: `NUXT_PUBLIC_DOCS_SITE_URL`** | Target custom domain / Pages URL (e.g. `https://docs.txun.example`) for canonical links, `hreflang`, and `sitemap.xml` |

### Post-Deploy Verification Checklist

1. Direct URL access to `/ja`, `/en`, `/ja/guide/getting-started`, `/en/api/intent`, `/ja/cookbook/minimal-app` returns HTTP 200 static HTML.
2. Language switcher preserves page ID and `#anchor` across `/ja/` ↔ `/en/`.
3. Client-side search (`⌘K`) loads the revision-matched MiniSearch data from `/docs-data/` without external services.
4. No Service Worker is registered on the docs origin (no cache interference with TxunOS OS).

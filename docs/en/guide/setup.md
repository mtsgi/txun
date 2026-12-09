---
id: guide/setup
title: Environment Setup
description: Prerequisites, local development workflow, build scripts, and documentation generation commands.
section: guide
order: 2
keywords:
  - setup
  - install
  - npm ci
  - dev
  - build
---

<a id="prerequisites"></a>
## Prerequisites

TxunOS pins its reference Node.js and npm versions in root `package.json` under `volta` (compatible with Node 22+ and Node 24 native TypeScript execution).

```bash title="Verify runtime versions"
node -v
npm -v
```

<a id="installation"></a>
## Installation and Local Dev

Running `npm ci` at the repository root installs all npm workspaces and automatically executes `postinstall` (`nuxt prepare` followed by `docs:generate`).

```bash title="Install dependencies and start dev server"
npm ci
npm run dev
```

Open `http://localhost:3000` in your browser once the dev server is ready.

> [!TIP]
> In a clean checkout, `nuxt prepare` generates Nuxt types before `docs:generate` reads them to extract the API reference. The root `postinstall` enforces this order.

<a id="common-commands"></a>
## Common Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start the TxunOS development server |
| `npm run build` | Generate docs assets and build TxunOS for production |
| `npm run preview` | Preview the production TxunOS build locally |
| `npm run docs:generate` | Regenerate Markdown pages, TypeScript API data, and search indexes |
| `npm run docs:verify` | Validate JA/EN parity, links, anchors, API extraction, and sample types |
| `npm run dev --workspace @txun/docs-site` | Run the standalone external docs site (`sites/docs`) in dev mode |
| `npm run docs:build` | Generate docs data and statically generate `sites/docs` (SSG) |
| `npm run lint` | Run ESLint across the repository |
| `npm run typecheck` | Run Nuxt TypeScript typecheck |
| `npm run test:unit -- --run` | Run Vitest unit tests |
| `npm run test:nuxt -- --run` | Run Vitest Nuxt integration tests |
| `npm run pack:workspaces` | Dry-run `npm pack` across all workspaces |

<a id="github-pages-build"></a>
## GitHub Pages Subpath Build

Validate the `/txun/` subpath build and output integrity using:

```bash title="GitHub Pages preset build & verification"
NUXT_APP_BASE_URL=/txun/ npm run build -- --preset github_pages
node scripts/check-pages-index.mjs .output/public/index.html
```

For external documentation deployment on Cloudflare Pages, see [Testing, CI & External Deployment](./testing-ci.md#cloudflare-pages).

---
title: "Setup and builds"
description: "Install dependencies, run TxunOS, and build the desktop and docs."
order: 20
---

# Setup and builds

<a name="local"></a>

## Local environment

Use the Node and npm versions declared in the root package's Volta configuration. From the repository root, install the locked workspaces and start Nuxt. Use the local URL printed by Nuxt; localhost supports the secure-context browser APIs used in development.

```bash
npm ci
npm run dev
```

<a name="builds"></a>

## Build outputs

The normal build writes to the root `.output`. GitHub Pages uses the `/txun/` base and validates its static index. The separate docs build writes to `sites/docs/.output/public` (see [maintenance](maintenance.md#deployment)).

```bash
npm run build
NUXT_APP_BASE_URL=/txun/ npm run build -- --preset github_pages
node scripts/check-pages-index.mjs .output/public/index.html
npm run docs:build
npm run docs:verify:site
```

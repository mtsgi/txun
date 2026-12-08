---
title: "Maintain and publish the docs"
description: "Add paired Markdown pages, keep API references in sync, and deploy on Cloudflare Pages."
order: 70
---

# Maintain and publish the docs

<a name="authoring"></a>

## Add and translate content

Add matching paths under `docs/ja` and `docs/en`. The relative path without `.md` is the stable page ID. Set `title`, `description`, and `order` in YAML front matter. Keep the same explicit anchor names and order in both files. Place an anchor such as `<a name="example"></a>` on its own line before a heading. Link to other Markdown files with relative paths so GitHub can resolve the links too.

<a name="generation"></a>

## Update API and examples

Edit the explicit API surface in `packages/docs-engine/api-surface.mjs` when adding or changing a supported export. Put the API marker in both corresponding reference pages. Describe usage and errors in each language. Keep compiled sample regions in `docs/examples` and reference their IDs from the fenced snippets. Run the following commands with the prepared Nuxt workspace.

```bash
npm run docs:generate
npm run docs:verify
npm run pack:workspaces
```

<a name="deployment"></a>

## Cloudflare Pages

In Cloudflare Pages, connect the `mtsgi/txun` GitHub repository to a dedicated project for docs. Choose `main` as the production branch and the repository root as the root directory. Choose the Node/npm versions declared by the repository, set the build command to `npm run docs:build`, and set the output directory to `sites/docs/.output/public`. Set `NUXT_PUBLIC_DOCS_SITE_URL` to the production HTTPS origin and attach its custom domain if applicable. Preview deployments use `CF_PAGES_URL` when a canonical origin is not configured. The production OS remains on its own GitHub Pages origin.

Check the built files locally with `npm run docs:verify:site`, then open a deep link in each locale on the live project.

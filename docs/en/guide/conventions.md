---
id: guide/conventions
title: Development Conventions & Docs Workflow
description: TypeScript strict rules, JSDoc guidelines, pure utility separation, and the end-to-end documentation authoring workflow.
section: guide
order: 9
keywords:
  - conventions
  - typescript
  - jsdoc
  - eslint
  - docs workflow
---

<a id="typescript-rules"></a>
## TypeScript & ESLint Rules

- Code against `strict: true` and `noUncheckedIndexedAccess`, guarding array index lookups for `undefined`.
- Never use `any`; narrow `unknown` values explicitly.
- Always use `import type` for type-only imports.
- Annotate explicit return types and JSDoc comments on exported functions, interfaces, types, and Pinia actions.
- Follow the repository ESLint stylistic config (`commaDangle: 'never'`, `braceStyle: '1tbs'`, single quotes, no semicolons).

<a id="pure-utils-separation"></a>
## Pure Utility Separation

Keep core algorithms (`layers/core/app/utils/window-manager.ts`, `layers/core/app/utils/intent.ts`, `packages/docs-engine/src/runtime/search.ts`) free from Vue/Nuxt runtime dependencies so they remain fast and deterministic to unit test in Node.

<a id="docs-authoring-workflow"></a>
## Documentation Authoring Workflow

1. **Edit Japanese and English sources together**:
   - Create or update matching `docs/ja/<section>/<slug>.md` and `docs/en/<section>/<slug>.md` files with the same `id` and `order`.
   - Place `<a id="ascii-anchor"></a>` above headings so Japanese and English anchors stay identical and work directly on GitHub as well as in Developer Docs and `sites/docs`.
2. **Update public API metadata when APIs change**:
   - Register newly exposed symbols in `docs/api-manifest.json` and document them in `docs/api-descriptions/ja.json` and `en.json`.
3. **Keep key code examples type-checked**:
   - Put verified TypeScript/Vue code in `docs/examples/` inside `// #region <name>` markers and reference `sample="<name>"` on the Markdown code fence.
4. **Regenerate and validate**:

```bash title="Regenerate docs and run checks"
npm run docs:build
npm run docs:check
```

> [!TIP]
> `npm run build`, `npm run docs:site:build`, and `@txun/developer-docs`'s `prepack` script automatically invoke `docs:build`, ensuring packaged artifacts are never distributed stale.

---
title: "Testing and CI"
description: "Run the repository checks and follow development conventions."
order: 60
---

# Testing and CI

<a name="checks"></a>

## Local checks

Run lint, Nuxt type checking and the Vitest projects from the root. Pure logic belongs in `test/unit`; mount composables and components that rely on Nuxt in `test/nuxt`. Use a production Chromium build for service-worker, storage, and responsive behavior.

```bash
npm run lint
npm run typecheck
npm run test:unit -- --run
npm run test:nuxt -- --run
npm run docs:verify
npm run pack:workspaces
```

<a name="conventions"></a>

## Code conventions

Use type-only imports and return types for public functions and store actions. Guard indexed reads and narrow unknown values. Keep browser I/O in the appropriate host or app layer, pure window geometry in utilities, and shared state in Pinia. Add Japanese TSDoc to public declarations and update the corresponding bilingual docs when their behavior changes.

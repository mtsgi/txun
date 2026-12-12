---
id: guide/getting-started
title: Getting Started
description: Overview of TxunOS, its independent Nuxt Layers architecture, and how to navigate the developer documentation.
section: guide
order: 1
keywords:
  - txunos
  - getting started
  - overview
  - developer docs
---

**TxunOS** is a browser desktop environment built with **Nuxt 4 (SPA)** and **Nuxt UI v4**. It consists of the `@txun/core` runtime layer plus independent app layer packages that host applications can selectively `extends`.

> [!NOTE]
> These docs are served from a single Markdown, TypeScript API, and search index pipeline across both the built-in **Developer Docs** OS app and the standalone external documentation site.

<a id="what-you-can-build"></a>
## What You Can Build

- Independent app layers running inside draggable, resizable windows with 8-way snap zones
- File-aware apps unifying OPFS internal drives and File System Access API external mounts via [`FileRef`](../api/filesystem.md#fileref-model)
- Loosely coupled inter-app workflows using the [Intent System](../api/intent.md#url-patterns), including files, text, HTTP(S) URLs, and custom schemes such as `txun://docs/...`
- Multilingual, adaptive interfaces built with `@nuxtjs/i18n`, Nuxt UI design tokens, and CSS container queries (`@container`)

<a id="doc-structure"></a>
## Three-Part Documentation Structure

1. **Guide**: [Environment Setup](./setup.md#installation), [Nuxt Layers / npm Workspaces](./layers-workspaces.md#layer-anatomy), [Architecture](./architecture.md#core-shell), [App Creation & Distribution](./app-development.md#register-app), [UI/UX](./ui-ux.md#container-queries), [i18n](./i18n.md#locale-merging), [Testing & CI](./testing-ci.md#commands), and [Development Conventions](./conventions.md#typescript-rules)
2. **API Reference**: Signatures, parameters, return types, stores, interfaces, and shared Vue components auto-generated from TypeScript & TSDoc ([API Reference Overview](../api/overview.md#api-surface))
3. **Cookbook**: Compile-verified practical recipes ([Minimal App](../cookbook/minimal-app.md#registration), [File Operations](../cookbook/file-operations.md#open-and-read), [Intent Integration](../cookbook/intent-integration.md#declaring-rules), [State Persistence](../cookbook/state-persistence.md#storage-composable), [Common UI](../cookbook/common-ui.md#dialogs-and-toast), and [Multilingual & Responsive UI](../cookbook/i18n-responsive.md#responsive-component))

<a id="quick-navigation"></a>
## Next Steps

- New to the repository? Start with [Environment Setup](./setup.md#installation).
- Ready to build your first app layer? Follow [Building a Minimal App](../cookbook/minimal-app.md#registration).
- Inside TxunOS Terminal, run `intent open txun://docs/guide/setup#installation` to jump straight to any page and section.

- [Edit and recover documents in Text Editor](./text-editor.md#editing).

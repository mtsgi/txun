---
title: "Workspaces and layers"
description: "Understand how the Nuxt host, Core, applications, and docs fit together."
order: 30
---

# Workspaces and layers

<a name="layers"></a>

## Host and layers

The root host extends `layers/core` and the individual built-in app layers. The Core app directory contains desktop components, composables, stores and utilities. Each app layer owns its plugins, global app component registration and i18n messages. Nuxt merges configured layers and prepares auto-imports for the chosen host.

<a name="workspaces"></a>

## Workspaces and packaging

npm Workspaces links the layers for monorepo development. Keep peer dependency requirements in the layer package, source assets in the package's `files`, and generated artifacts in a dedicated included directory when needed. Use the layer's own package name in external hosts. See [app layers](app-layer.md#distribution).

<a name="docs"></a>

## Documentation pipeline

Both readers use the same generated page IDs, API contracts and search records. The desktop adapter supplies a window and local storage. The web adapter supplies routes, static HTML and metadata. See [maintenance](maintenance.md).

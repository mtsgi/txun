---
title: "Virtual desktops"
description: "Manage virtual desks and move windows between them."
order: 110
---

# Virtual desktops

<a name="operations"></a>

## Actions and overview

Use `useVirtualDesktop` in setup. Add a desk, rename it, switch by ID, or use next/previous navigation. `moveWindowToDesktop` takes a window ID and target desk ID. `openOverview` and `closeOverview` control the desktop switcher. Each `VirtualDesktop` has its own identity; retain IDs across asynchronous UI instead of using array indices.

<a name="persistence"></a>

## Workspace state

The shell manages persistence for desktop and window state. For app-local settings, use [desktop storage](state.md).

<a name="reference"></a>

## Generated reference

Core declarations and selected public members from the current source revision.

<!-- docs-api: desktops -->

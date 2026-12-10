---
id: guide/ui-ux
title: UI, UX & Responsive Design
description: Nuxt UI v4 component standards, Lucide icons, @container window queries, theme tokens, and accessible dialog patterns.
section: guide
order: 6
keywords:
  - nuxt ui
  - lucide
  - container query
  - responsive
  - theme
  - dark mode
---

<a id="nuxt-ui-first"></a>
## Nuxt UI v4 First

Prefer Nuxt UI v4 components and semantic design tokens over raw HTML elements and hard-coded colors:

- **Inputs**: `UInput`, `UTextarea`, `USelect`, `USwitch`, `UCheckbox`, `URadioGroup`
- **Actions & Overlays**: `UButton`, `UDropdownMenu`, `UContextMenu`, `UPopover`, `UTooltip`, `UModal`
- **Data & Feedback**: `UBadge`, `UKbd`, `UTabs`, `UProgress`, `USkeleton`, `UIcon`, `UAlert`
- **Theme Tokens**: Use `--ui-bg`, `--ui-bg-elevated`, `--ui-text`, `--ui-border`, and `--ui-primary` so light and dark themes switch seamlessly.

<a id="icon-conventions"></a>
## Lucide Icons & Icon-Only Buttons

- Standardize all icons on Lucide (`i-lucide-*`, e.g., `i-lucide-book-open`, `i-lucide-panel-left`, `i-lucide-search`).
- Every icon-only `UButton` must include `aria-label` and centered icon alignment (`justify-content: center`).

<a id="container-queries"></a>
## Container Queries (`@container`) vs Media Queries

`AppWindow.vue` declares `container-type: inline-size;` on `.window-content`. App components should react to window resizing with **`@container`** instead of viewport media queries:

| Scope | Query Type | Usage |
|---|---|---|
| App components (`*App.vue`) | `@container (max-width: ...)` | Collapse sidebars, stack columns, hide secondary labels when resized narrow |
| OS shell (`TaskBar.vue`, `DesktopShell.vue`) | `@media (max-width: ...)` | Switch desktop vs mobile shell chrome based on viewport size |

See the [Multilingual & Responsive UI Cookbook](../cookbook/i18n-responsive.md#responsive-component) for a verified component example.

<a id="shared-dialogs-ux"></a>
## Shared Dialogs & Destructive Actions

Use [`useWindowDialog`](../api/dialogs.md#window-dialog) instead of `window.alert` / `window.confirm` or custom modals. Pass `destructive: true` on irreversible delete or reset confirmations.


File selection uses `useFileDialog(windowId)`. Pass the app’s window ID so the dialog follows the window’s visibility and size. The file dialog returns drive-aware references and the caller handles reading and writing. See the [file dialog API](../api/dialogs.md#file-dialog).
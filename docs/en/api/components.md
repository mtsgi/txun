---
id: api/components
title: Shared Components
description: Props, emits, and integration notes for @txun/core Vue components including DesktopShell, DesktopAppWindow, shared dialogs, DesktopTaskBar, and DesktopAppLauncher.
section: api
order: 8
apiGroup: components
keywords:
  - DesktopShell
  - DesktopAppWindow
  - DesktopWindowDialog
  - DesktopFileDialog
  - FileBrowserToolbar
  - FileBrowserSidebar
  - FileBrowserEntries
  - DesktopIntentChooser
  - DesktopTaskBar
  - DesktopAppLauncher
---

<a id="desktop-shell"></a>
## `DesktopShell` & Global Hosts

Mounting a single `<DesktopShell />` in the host entry page (`app/pages/index.vue`) initializes the wallpaper, window container, taskbar, launcher, spotlight, shared dialogs, and Intent chooser modals.

<a id="app-window"></a>
## `DesktopAppWindow` & Container Queries

Each app component is rendered inside `DesktopAppWindow`'s `.window-content` container, which already sets `container-type: inline-size`. App layers can write `@container (max-width: ...)` rules directly without re-declaring container context.

<a id="file-browser"></a>
## Shared File Browser

`FileBrowserToolbar` takes the current folder and history availability and emits `navigate`, `back`, `forward`, `up`, and `refresh`. Bind the `layout`, `search`, `recursive`, and `sort` models. Add host controls in the `leading` and `actions` slots.

`FileBrowserSidebar` shows drives and favorites and emits `navigate` and `toggle`. Pass `expanded`, `treeRows`, and `treeErrors` from the host’s `useFileBrowser`. Files adds its drive management in the `drive-heading` and `drive-actions` slots.

`FileBrowserEntries` takes `entries`, `selected`, `layout`, `available`, and `loading`, and emits `select` and `activate`. The host owns the selection. All three components are available from the Core layer.

<a id="isolated-html-preview"></a>
## Isolated HTML preview

IsolatedHtmlPreview renders HTML and inline CSS in an opaque-origin frame. External resource loads, parent and storage access, popups and top-level navigation are blocked. Inline scripts are disabled by default. Change revision to reload the same snapshot.

Settings invokes useWindowCloseGuard during app data deletion. Await saves and checkpoints during preparation. Return false on failure or cancellation. Writes are blocked during deletion after all windows close. See the [app storage contract](devices-storage.md#desktop-storage).

~~~vue title="guarded-preview.vue" sample="guarded-preview"
<script setup lang="ts">
const { windowId } = defineProps<{ windowId: string }>()
const html = ref('')
const dialog = useWindowDialog(windowId)

useWindowCloseGuard(windowId, async () => {
  const snapshot = html.value
  if (!snapshot) return true
  const action = await dialog.choose({
    title: 'Discard the preview?',
    choices: [{ id: 'discard', label: 'Discard', destructive: true }]
  })
  return action === 'discard' && { validate: () => html.value === snapshot }
})
</script>

<template>
  <UTextarea v-model="html" />
  <IsolatedHtmlPreview
    :html="html"
    title="HTML preview"
  />
</template>
~~~

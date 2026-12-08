---
title: "Use shared dialogs"
description: "Select a text file and confirm an in-window destructive action."
order: 230
---

# Use shared dialogs

<a name="example"></a>

## Choose and confirm

Obtain the dialog composables with `useWindowDialog(windowId)` and `useFileDialog()`. Treat dismissal as an ordinary outcome. Capture the current value before asking for confirmation.

```ts docs/examples/ExampleNotesApp.vue sample=dialogs
async function loadNote(): Promise<void> {
  const target = await files.open({ mode: 'open-file', filters: ['.txt'] })
  if (!target || Array.isArray(target)) return
  note.value = await fs.readTextFile(target)
}

async function clearNote(): Promise<void> {
  const value = note.value
  const confirmed = await dialog.confirm({
    title: t('apps.exampleNotes.clear'),
    destructive: true
  })
  if (confirmed && note.value === value) note.value = ''
}
```

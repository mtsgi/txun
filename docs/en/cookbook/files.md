---
title: "Read and write files"
description: "Read and update a text file on the default OPFS mount."
order: 210
---

# Read and write files

<a name="example"></a>

## Save an app-owned note

Build a mount-scoped reference from the filesystem composable. The example uses a dedicated file and opts in to replacing its own previous contents.

```ts docs/examples/ExampleNotesApp.vue sample=filesystem
async function saveNote(value: string): Promise<string> {
  await fs.restoreMounts()
  const target = { mountId: fs.defaultMountId, path: '/example-note.txt' }
  await fs.writeTextFile(target, value, { overwrite: true })
  return fs.readTextFile(target)
}
```

<a name="errors"></a>

## Handle failures

Catch storage and permission errors around the user action. When the file belongs to a user-selected destination, use the [file dialog](dialogs.md) and preserve its overwrite result.

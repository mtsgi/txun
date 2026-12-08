---
title: "Send and receive Intent"
description: "Open a docs deep link and receive text in a window."
order: 220
---

# Send and receive Intent

<a name="example"></a>

## Send a URL and receive text

Use the window ID to associate the sender and receiver with the active app. Declare the receiver capabilities from the [registration recipe](minimal-app.md#register).

```ts docs/examples/ExampleNotesApp.vue sample=intent
const { dispatchIntent } = useIntent(windowId)
async function openFilesystemDocs() {
  return await dispatchIntent({
    action: 'open',
    items: [{ kind: 'url', url: 'txun://docs/api/filesystem#operations' }]
  })
}

useAppIntent(windowId, ({ items }, signal) => {
  for (const item of items) {
    if (!signal.aborted && item.kind === 'text') note.value = item.text
  }
})
```

<a name="results"></a>

## Check dispatch results

Use the returned status or per-item results to report a cancelled operation or missing handler. For a download or another long-running task, check the abort signal again after each await. [Intent reference](../api/intent.md).

---
id: cookbook/common-ui
title: Common UI Patterns
description: Practical recipe combining useWindowDialog, useDesktopNotification, and useClipboard for consistent OS UX.
section: cookbook
order: 5
keywords:
  - cookbook
  - useWindowDialog
  - useDesktopNotification
  - useClipboard
  - destructive
---

<a id="dialogs-and-toast"></a>
## Validated Prompt, Destructive Confirm, Clipboard Copy & Toast

Pass your component's `windowId` to `useWindowDialog(windowId)` so pending dialogs cancel automatically when the window closes:

```ts title="common-ui-actions.ts" sample="common-ui-actions"
/** 共通ダイアログ・デスクトップ通知・クリップボード連携を組み合わせた操作例。 */
export async function renameAndCopyShareLink(windowId: string, currentName: string): Promise<string | null> {
  const dialog = useWindowDialog(windowId)
  const { notify } = useDesktopNotification()
  const { copyText } = useClipboard()

  const nextName = await dialog.prompt({
    title: 'Rename item',
    initialValue: currentName,
    validate: value => value.includes('/') ? 'Slashes are not allowed.' : undefined
  })
  if (!nextName) return null

  const confirmed = await dialog.confirm({
    title: 'Replace existing name?',
    description: `Rename “${currentName}” to “${nextName}”?`,
    destructive: true
  })
  if (!confirmed) return null

  await copyText(`txun://docs/guide/getting-started#${encodeURIComponent(nextName)}`)
  notify('Renamed and copied link', { type: 'success', icon: 'i-lucide-check' })
  return nextName
}
```

<a id="related-apis"></a>
## Related APIs

- [Dialogs API Reference](../api/dialogs.md#window-dialog)
- [Notifications & Clipboard API Reference](../api/notifications-clipboard.md#notifications)

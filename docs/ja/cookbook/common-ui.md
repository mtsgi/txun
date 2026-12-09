---
id: cookbook/common-ui
title: 共通 UI（ダイアログ・通知・クリップボード）
description: useWindowDialog・useDesktopNotification・useClipboard を組み合わせた一貫性のあるユーザー操作フローの実装レシピです。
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
## 入力検証・破壊的確認・クリップボードコピー・通知の連携

アプリ固有の `windowId` を `useWindowDialog(windowId)` へ渡すことで、ウィンドウ終了時の自動キャンセルとデスクトップ共通のモーダル体験を同時に得られます。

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
## 関連 API

- [ダイアログ API リファレンス](../api/dialogs.md#window-dialog)
- [通知・クリップボード API リファレンス](../api/notifications-clipboard.md#notifications)

// #region common-ui-actions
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
// #endregion common-ui-actions

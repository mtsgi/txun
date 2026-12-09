// #region file-operations
import type { FileRef } from '@txun/core/stores/filesystem'

/** ファイル選択ダイアログで Markdown を開き、内容を読み込む例。 */
export async function openAndReadNote(windowId: string): Promise<{ ref: FileRef, text: string } | null> {
  const fileSystem = useFileSystem()
  const fileDialog = useFileDialog()
  const dialog = useWindowDialog(windowId)
  const { notify } = useDesktopNotification()

  const picked = await fileDialog.open({
    mode: 'open-file',
    filters: ['md', 'txt'],
    initialPath: '/Documents'
  })

  if (!picked || Array.isArray(picked)) return null

  const ref: FileRef = { mountId: picked.mountId, path: picked.path }
  const text = await fileSystem.readTextFile(ref)
  notify(`Loaded ${ref.path}`, { type: 'success', icon: 'i-lucide-file-text' })

  const shouldSaveCopy = await dialog.confirm({
    title: 'Backup',
    description: `Create a backup copy of ${ref.path}?`
  })
  if (shouldSaveCopy) {
    await fileSystem.writeTextFile({ mountId: ref.mountId, path: `${ref.path}.bak` }, text)
  }

  return { ref, text }
}
// #endregion file-operations

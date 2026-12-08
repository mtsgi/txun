import type { FileSystemMount } from '../stores/filesystem'
import { isValidDriveName } from '../utils/filesystem-path'
import { useWindowDialog } from './useWindowDialog'
import { mapFileSystemError } from '../utils/filesystem-types'

/** ファイルシステムのエラーを利用中の言語で表示する。 */
export function useFileSystemMessages() {
  const { t } = useI18n()
  return (error: unknown): string => t(`core.desktop.filesystem.errors.${mapFileSystemError(error).code}`)
}

/** Files と Settings で共通のドライブ管理操作。 */
export function useDriveManagement(windowId: string) {
  const fs = useFileSystem()
  const { t } = useI18n()
  const { notify } = useDesktopNotification()
  const message = useFileSystemMessages()
  const dialog = useWindowDialog(windowId)

  function validateName(value: string): string | undefined {
    return isValidDriveName(value) ? undefined : t('core.desktop.dialog.invalidName')
  }

  async function create(): Promise<void> {
    const name = await dialog.prompt({
      title: t('core.desktop.filesystem.create'),
      inputLabel: t('core.desktop.dialog.name'),
      confirmLabel: t('core.desktop.dialog.create'),
      validate: validateName
    })
    if (name === null) return
    try {
      await fs.createDrive(name)
    } catch (error) {
      notify(message(error), { type: 'error' })
    }
  }

  async function addExternal(): Promise<void> {
    try {
      await fs.addMount()
    } catch (error) {
      notify(message(error), { type: 'error' })
    }
  }

  async function rename(mount: FileSystemMount): Promise<void> {
    const name = await dialog.prompt({
      title: t('core.desktop.filesystem.rename'),
      inputLabel: t('core.desktop.dialog.name'),
      initialValue: mount.name,
      validate: validateName
    })
    if (name === null || name.trim() === mount.name) return
    try {
      await fs.renameDrive(mount.id, name)
    } catch (error) {
      notify(message(error), { type: 'error' })
    }
  }

  async function refresh(mount: FileSystemMount): Promise<void> {
    try {
      const permission = await fs.refreshPermission(mount.id)
      if (permission === 'denied' || permission === 'prompt') {
        notify(t('core.desktop.filesystem.errors.PERMISSION_DENIED'), { type: 'error' })
      }
    } catch (error) {
      notify(message(error), { type: 'error' })
    }
  }

  async function remove(mount: FileSystemMount): Promise<void> {
    const isInternal = mount.kind === 'internal'
    const key = isInternal ? 'deleteConfirm' : 'unmountConfirm'
    const action = t(isInternal ? 'core.desktop.filesystem.delete' : 'core.desktop.filesystem.unmount')
    if (!await dialog.confirm({
      title: action,
      description: t(`core.desktop.filesystem.${key}`, { name: mount.name }),
      confirmLabel: action,
      destructive: isInternal
    })) return
    try {
      await fs.removeMount(mount.id)
    } catch (error) {
      notify(message(error), { type: 'error' })
    }
  }

  function items(mount: FileSystemMount) {
    if (mount.kind === 'external') {
      return [
        { label: t('core.desktop.filesystem.reconnect'), icon: 'i-lucide-key-round', onSelect: () => void refresh(mount) },
        { label: t('core.desktop.filesystem.unmount'), icon: 'i-lucide-unplug', onSelect: () => void remove(mount) }
      ]
    }

    const choices = [
      { label: t('core.desktop.filesystem.rename'), icon: 'i-lucide-pencil', onSelect: () => void rename(mount) }
    ]
    if (mount.id !== fs.defaultMountId) {
      choices.push({ label: t('core.desktop.filesystem.delete'), icon: 'i-lucide-trash-2', onSelect: () => void remove(mount) })
    }
    return choices
  }

  return { create, addExternal, items }
}

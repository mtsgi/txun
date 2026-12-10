import { defineStore } from 'pinia'
import { useDesktopStorage } from '../composables/useDesktopStorage'
import { DEFAULT_MOUNT_ID, useFileSystemStore } from './filesystem'
import { normalizeFsPath } from '../utils/filesystem-path'
import type { FileRef } from '../utils/filesystem-types'
import type { FileDialogRequestOptions, FileDialogOutcome } from '../contracts/file-dialog'
import { useWindowDialogStore } from './window-dialog'

/** ファイル要求とアプリ単位の前回利用フォルダを管理する。 */
export const useFileDialogStore = defineStore('file-dialog', () => {
  const dialogs = useWindowDialogStore()
  const filesystem = useFileSystemStore()
  const storage = useDesktopStorage()
  const recent = new Map<string, FileRef>()
  const writes = new Map<string, Promise<void>>()

  /** ファイル要求を親ウィンドウのキューに追加する。 */
  function request(windowId: string, file: FileDialogRequestOptions): Promise<FileDialogOutcome> {
    return dialogs.requestFile(windowId, structuredOptions(file))
  }

  /** 利用可能な初期フォルダを優先順位に従って決定する。 */
  async function initialDirectory(appId: string, initial?: FileRef): Promise<FileRef> {
    await filesystem.restoreMounts()
    const root = { mountId: DEFAULT_MOUNT_ID, path: '/' }
    async function available(ref?: FileRef | null): Promise<FileRef | undefined> {
      if (!ref || typeof ref.mountId !== 'string' || typeof ref.path !== 'string') return
      const normalized = { mountId: ref.mountId, path: normalizeFsPath(ref.path) }
      const entry = await filesystem.stat(normalized).catch(() => null)
      if (entry?.kind === 'directory') return normalized
    }
    const explicit = await available(initial)
    if (explicit) return explicit
    const persisted = recent.has(appId) ? undefined : await storage.loadState<FileRef>(storageKey(appId)).catch(() => null)
    return await available(recent.get(appId) ?? persisted) ?? root
  }

  /** 確定した利用先を、同じアプリの確定順に保存する。 */
  function remember(appId: string, ref: FileRef): Promise<void> {
    const target = { mountId: ref.mountId, path: ref.path }
    recent.set(appId, target)
    const write = (writes.get(appId) ?? Promise.resolve())
      .then(() => storage.saveState(storageKey(appId), target))
      .catch(() => {})
      .finally(() => { if (writes.get(appId) === write) writes.delete(appId) })
    writes.set(appId, write)
    return write
  }

  return { request, initialDirectory, remember }
})

function storageKey(appId: string): string {
  return 'file-dialog:recent-directory:' + appId
}

function structuredOptions(file: FileDialogRequestOptions): FileDialogRequestOptions {
  const options = { ...file.options, initialDirectory: file.options.initialDirectory && { ...file.options.initialDirectory } }
  if ('formats' in file.options) {
    Object.assign(options, {
      formats: file.options.formats?.map(format => format.allFiles
        ? { ...format }
        : {
            ...format,
            extensions: format.extensions && [...format.extensions],
            mimeTypes: format.mimeTypes && [...format.mimeTypes]
          })
    })
  }
  return { ...file, options }
}

import { defineStore } from 'pinia'
import { ref, onScopeDispose } from 'vue'
import { basenameFsPath, dirnameFsPath, isValidDriveName, isValidFsEntryName, joinFsPath, normalizeFsPath, splitFsPath } from '../utils/filesystem-path'
import {
  DEFAULT_MOUNT_ID,
  deleteExternalMount,
  deleteInternalDrive,
  loadExternalMounts,
  loadInternalDrive,
  loadInternalDrives,
  openOpfsNamespace,
  registerInitialPersistRequest,
  saveExternalMount,
  saveInternalDrive
} from '../utils/filesystem-storage'
import type { InternalDriveRecord } from '../utils/filesystem-storage'
import { recoverZipExports } from '../utils/filesystem-export-cache'
import { findEntry, validateTransfer, writeEntry } from '../utils/filesystem-transfer'
import { DesktopFileSystemError, mapFileSystemError } from '../utils/filesystem-types'
import type {
  DirectoryHandle,
  FileRef,
  FileSystemChange,
  FileSystemEntry,
  FileSystemErrorCode,
  FileSystemMount,
  FileSystemPermissionState,
  FileTransferOptions,
  FileWriteOptions
} from '../utils/filesystem-types'

export { DEFAULT_MOUNT_ID, DesktopFileSystemError }
export type {
  FileRef,
  FileSystemChange,
  FileSystemEntry,
  FileSystemErrorCode,
  FileSystemMount,
  FileSystemPermissionState,
  FileTransferOptions,
  FileWriteOptions
}

const STANDARD_FOLDERS = ['Documents', 'Downloads', 'Pictures', 'Music', 'Videos']

/** ストレージ永続化の状態。 */
export type StoragePersistence = 'unknown' | 'unsupported' | 'persisted' | 'best-effort' | 'error'

type DirectoryPicker = (options: { mode: 'readwrite' }) => Promise<DirectoryHandle>

function externalPicker(): DirectoryPicker | undefined {
  if (typeof window === 'undefined') return undefined
  return (window as Window & { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker
}

function checkedPath(ref: FileRef): string {
  if (!ref.path.startsWith('/') || ref.path.includes('\\') || ref.path.includes('\0')) {
    throw new DesktopFileSystemError('INVALID_PATH', 'An absolute path is required', ref.path)
  }
  return normalizeFsPath(ref.path)
}

function checkName(name: string): void {
  if (!isValidFsEntryName(name)) throw new DesktopFileSystemError('INVALID_PATH', 'Invalid name', name)
}

function driveName(name: string): string {
  if (!isValidDriveName(name)) {
    throw new DesktopFileSystemError('INVALID_PATH', 'Invalid drive name', name)
  }
  return name.trim()
}

function internalMount(record: InternalDriveRecord, available: boolean): FileSystemMount {
  const { id, name, createdAt, updatedAt } = record
  return { id, name, createdAt, updatedAt, kind: 'internal', permission: available ? 'granted' : 'unknown', available }
}

function assertNotRoot(ref: FileRef): void {
  if (ref.path === '/') throw new DesktopFileSystemError('INVALID_PATH', 'Cannot modify a drive root', ref.path)
}

/** ドライブの永続化、操作、変更通知を管理する。 */
export const useFileSystemStore = defineStore('filesystem', () => {
  const mounts = ref<FileSystemMount[]>([])
  const isRestored = ref(false)
  const isRequesting = ref(false)
  const isOpfsSupported = ref(false)
  const isExternalSupported = ref(false)
  const internalError = ref<FileSystemErrorCode | null>(null)
  const externalError = ref<FileSystemErrorCode | null>(null)
  const persistence = ref<StoragePersistence>('unknown')

  const handles = new Map<string, DirectoryHandle>()
  const subscribers = new Set<(change: FileSystemChange) => void>()
  let drivesRoot: DirectoryHandle | undefined
  let initializing: Promise<void> | undefined
  let mutationTail = Promise.resolve()

  // 同じオリジンの別タブにも確定した変更だけを伝える。受信分は再送しない。
  const channel = typeof window !== 'undefined' && typeof BroadcastChannel === 'function'
    ? new BroadcastChannel('txun:file-changes')
    : undefined
  if (channel) {
    channel.onmessage = event => deliver(event.data)
    onScopeDispose(() => channel.close())
  }
  function emit(change: FileSystemChange): void {
    deliver(change)
    if ('target' in change && channel) {
      const ref = (file: FileRef) => ({ mountId: file.mountId, path: file.path })
      channel.postMessage({ ...change, target: ref(change.target), ...('source' in change ? { source: ref(change.source) } : {}) })
    }
  }
  function deliver(change: FileSystemChange): void {
    for (const listener of subscribers) {
      try {
        listener(change)
      } catch (error) {
        console.error('File system listener failed', error)
      }
    }
  }

  function serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = mutationTail.then(() => {
      const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
      return locks ? locks.request('txunos-filesystem', operation) : operation()
    })
    mutationTail = result.then(() => {}, () => {})
    return result
  }

  function publishMount(mount: FileSystemMount, handle?: DirectoryHandle): void {
    const current = mounts.value.find(item => item.id === mount.id)
    if (current) Object.assign(current, mount)
    else mounts.value.push(mount)
    if (handle) handles.set(mount.id, handle)
    else handles.delete(mount.id)
    if (!current) emit({ kind: 'mount-add', mountId: mount.id })
  }

  function updatePermission(mount: FileSystemMount, permission: FileSystemPermissionState): void {
    const available = permission !== 'prompt' && permission !== 'denied'
    const changed = available !== mount.available || permission !== mount.permission
    mount.permission = permission
    mount.available = available
    if (changed) emit({ kind: 'mount-availability', mountId: mount.id })
  }

  async function restoreExternal(): Promise<void> {
    if (typeof indexedDB === 'undefined') return
    for (const { handle, ...record } of await loadExternalMounts()) {
      const permission = await handle.queryPermission?.({ mode: 'readwrite' }).catch(() => 'unknown' as const) ?? 'unknown'
      publishMount({
        ...record,
        kind: 'external',
        permission,
        available: permission !== 'prompt' && permission !== 'denied'
      }, handle)
    }
  }

  async function createDriveDirectory(root: DirectoryHandle, record: InternalDriveRecord): Promise<void> {
    const handle = await root.getDirectoryHandle(record.id, { create: true })
    if (record.id === DEFAULT_MOUNT_ID) {
      for (const folder of STANDARD_FOLDERS) await handle.getDirectoryHandle(folder, { create: true })
    }
    const ready = { ...record, status: 'ready' as const }
    await saveInternalDrive(ready)
    publishMount(internalMount(ready, true), handle)
  }

  async function restoreInternal(): Promise<void> {
    if (!isOpfsSupported.value) return
    const namespace = await openOpfsNamespace()
    void recoverZipExports(namespace).catch(() => {})
    const root = await namespace.getDirectoryHandle('drives', { create: true })
    drivesRoot = root
    const records = await loadInternalDrives()
    if (!records.some(record => record.id === DEFAULT_MOUNT_ID)) {
      const now = Date.now()
      const standard: InternalDriveRecord = {
        id: DEFAULT_MOUNT_ID, name: 'TxunOS', createdAt: now, updatedAt: now, status: 'creating'
      }
      await saveInternalDrive(standard)
      records.unshift(standard)
    }

    for (const record of records) {
      if (record.status === 'creating') {
        if (record.id === DEFAULT_MOUNT_ID) {
          await createDriveDirectory(root, record)
        } else {
          await root.removeEntry(record.id, { recursive: true }).catch((error: unknown) => {
            if (mapFileSystemError(error).code !== 'NOT_FOUND') throw error
          })
          await deleteInternalDrive(record.id)
        }
        continue
      }
      const handle = await root.getDirectoryHandle(record.id).catch((error: unknown) => {
        if (mapFileSystemError(error).code !== 'NOT_FOUND') throw error
        return undefined
      })
      if (record.status === 'deleting') {
        if (!handle) {
          await deleteInternalDrive(record.id)
          continue
        }
        await saveInternalDrive({ ...record, status: 'ready' })
      }
      publishMount(internalMount(record, !!handle), handle)
    }
    try {
      if (await registerInitialPersistRequest()) void requestPersistence()
      else void refreshPersistence()
    } catch {
      persistence.value = 'error'
    }
  }

  /** 両バックエンドを独立して復元し、同時初期化を共有する。 */
  function restoreMounts(): Promise<void> {
    if (initializing) return initializing
    if (isRestored.value && !internalError.value && !externalError.value) return Promise.resolve()
    isExternalSupported.value = !!externalPicker()
    isOpfsSupported.value = typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function'
    initializing = serialize(async () => {
      internalError.value = null
      externalError.value = null
      await Promise.all([
        restoreExternal().catch((error: unknown) => {
          externalError.value = mapFileSystemError(error, undefined, 'INITIALIZATION_FAILED').code
        }),
        restoreInternal().catch((error: unknown) => {
          internalError.value = mapFileSystemError(error, undefined, 'INITIALIZATION_FAILED').code
        })
      ])
      isRestored.value = true
    }).finally(() => { initializing = undefined })
    return initializing
  }

  /** ストレージが永続化されているかを取得する。 */
  async function refreshPersistence(): Promise<void> {
    if (typeof navigator.storage?.persisted !== 'function') {
      persistence.value = 'unsupported'
      return
    }
    try {
      persistence.value = await navigator.storage.persisted() ? 'persisted' : 'best-effort'
    } catch {
      persistence.value = 'error'
    }
  }

  /** 現在のオリジンに対して永続化を要求する。 */
  async function requestPersistence(): Promise<void> {
    if (typeof navigator.storage?.persist !== 'function') {
      persistence.value = 'unsupported'
      return
    }
    try {
      persistence.value = await navigator.storage.persist() ? 'persisted' : 'best-effort'
    } catch {
      persistence.value = 'error'
    }
  }

  /** オリジンの推定使用量と容量を取得する。 */
  async function estimateStorage(): Promise<StorageEstimate | undefined> {
    return await navigator.storage?.estimate?.()
  }

  function registeredMount(id: string): FileSystemMount {
    const mount = mounts.value.find(item => item.id === id)
    if (!mount) throw new DesktopFileSystemError('NO_MOUNT', 'Drive is unavailable', id)
    return mount
  }

  function requireDrivesRoot(): DirectoryHandle {
    if (!drivesRoot) {
      throw new DesktopFileSystemError(internalError.value ?? 'UNSUPPORTED', 'OPFS is unavailable')
    }
    return drivesRoot
  }

  /** 指定した名前の空の内蔵ドライブを作成する。 */
  async function createDrive(name: string): Promise<FileSystemMount> {
    const displayName = driveName(name)
    await restoreMounts()
    return await serialize(async () => {
      const root = requireDrivesRoot()
      const now = Date.now()
      const record: InternalDriveRecord = {
        id: crypto.randomUUID(), name: displayName, createdAt: now, updatedAt: now, status: 'creating'
      }
      try {
        await saveInternalDrive(record)
        await createDriveDirectory(root, record)
        return registeredMount(record.id)
      } catch (error) {
        try {
          await root.removeEntry(record.id, { recursive: true }).catch((failure: unknown) => {
            if (mapFileSystemError(failure).code !== 'NOT_FOUND') throw failure
          })
          await deleteInternalDrive(record.id)
        } catch {
          // 登録前の作成状態を残し、次の初期化で回復する。
        }
        throw mapFileSystemError(error, name, 'WRITE_FAILED')
      }
    })
  }

  /** 内蔵ドライブの表示名だけを更新する。 */
  async function renameDrive(id: string, name: string): Promise<void> {
    const displayName = driveName(name)
    await serialize(async () => {
      const mount = registeredMount(id)
      const record = mount.kind === 'internal' ? await loadInternalDrive(id) : undefined
      if (record?.status !== 'ready') throw new DesktopFileSystemError('NO_MOUNT', 'Internal drive is unavailable', id)
      const updated = { ...record, name: displayName, updatedAt: Date.now() }
      await saveInternalDrive(updated).catch((error: unknown) => {
        throw mapFileSystemError(error, name, 'WRITE_FAILED')
      })
      Object.assign(mount, internalMount(updated, mount.available))
      emit({ kind: 'mount-rename', mountId: id })
    })
  }

  /** 外部ディレクトリを利用者の操作で選択し、従来の形式で登録する。 */
  async function addMount(): Promise<FileSystemMount | null> {
    const picker = externalPicker()
    if (!picker) throw new DesktopFileSystemError('UNSUPPORTED', 'External directory picker is unavailable')
    if (isRequesting.value) return null
    isRequesting.value = true
    try {
      const handle = await picker.call(window, { mode: 'readwrite' })
      await restoreMounts()
      return await serialize(async () => {
        for (const record of await loadExternalMounts()) {
          if (await handle.isSameEntry(record.handle).catch(() => false)) {
            const { id, name, createdAt, updatedAt } = record
            const info = { id, name, createdAt, updatedAt }
            publishMount({ ...info, kind: 'external', permission: 'granted', available: true }, handle)
            emit({ kind: 'mount-availability', mountId: info.id })
            return registeredMount(info.id)
          }
        }
        const now = Date.now()
        const info = { id: crypto.randomUUID(), name: handle.name, createdAt: now, updatedAt: now }
        await saveExternalMount({ ...info, handle })
        publishMount({ ...info, kind: 'external', permission: 'granted', available: true }, handle)
        return registeredMount(info.id)
      })
    } catch (error) {
      const failure = mapFileSystemError(error)
      if (failure.code === 'CANCELLED') return null
      throw failure
    } finally {
      isRequesting.value = false
    }
  }

  /** 外部マウントの権限を明示的に再要求する。 */
  async function requestMountPermission(id: string): Promise<FileSystemPermissionState> {
    const mount = registeredMount(id)
    if (mount.kind === 'internal') return mount.permission
    const handle = handles.get(id)
    try {
      const permission = await handle?.requestPermission?.({ mode: 'readwrite' }) ?? 'unknown'
      if (mounts.value.includes(mount)) updatePermission(mount, permission)
      return permission
    } catch (error) {
      throw mapFileSystemError(error, id)
    }
  }

  /** 内蔵ドライブを削除するか、外部ドライブの登録を解除する。 */
  async function removeMount(id: string): Promise<void> {
    if (id === DEFAULT_MOUNT_ID) throw new DesktopFileSystemError('INVALID_PATH', 'Cannot remove the default drive', id)
    await serialize(async () => {
      try {
        const mount = registeredMount(id)
        if (mount.kind === 'external') {
          await deleteExternalMount(id)
        } else {
          const root = requireDrivesRoot()
          const record = await loadInternalDrive(id)
          if (!record) throw new DesktopFileSystemError('NO_MOUNT', 'Drive is unavailable', id)
          await saveInternalDrive({ ...record, status: 'deleting' })
          try {
            await root.removeEntry(id, { recursive: true })
          } catch (error) {
            if (mapFileSystemError(error).code !== 'NOT_FOUND') {
              await saveInternalDrive({ ...record, status: 'ready' })
              throw error
            }
          }
          handles.delete(id)
          mount.available = false
          emit({ kind: 'mount-availability', mountId: id })
          await deleteInternalDrive(id)
        }
        mounts.value = mounts.value.filter(item => item.id !== id)
        handles.delete(id)
        emit({ kind: 'mount-remove', mountId: id })
      } catch (error) {
        throw mapFileSystemError(error, id, 'WRITE_FAILED')
      }
    })
  }

  async function rootFor(id: string, mutating = false): Promise<DirectoryHandle> {
    const mount = registeredMount(id)
    const handle = handles.get(id)
    if (!handle) throw new DesktopFileSystemError('UNAVAILABLE', 'Drive is unavailable', id)
    if (mount.kind === 'external') {
      if (mutating && !(await loadExternalMounts()).some(record => record.id === id)) {
        updatePermission(mount, 'denied')
        throw new DesktopFileSystemError('NO_MOUNT', 'Drive was unmounted', id)
      }
      const permission = await handle.queryPermission?.({ mode: 'readwrite' }) ?? 'unknown'
      updatePermission(mount, permission)
      if (!mount.available) throw new DesktopFileSystemError('PERMISSION_DENIED', 'Drive permission is required', id)
    } else if (mutating && (await loadInternalDrive(id))?.status !== 'ready') {
      mount.available = false
      emit({ kind: 'mount-availability', mountId: id })
      throw new DesktopFileSystemError('NO_MOUNT', 'Drive was removed', id)
    }
    return handle
  }

  async function directory(root: DirectoryHandle, path: string): Promise<DirectoryHandle> {
    let current = root
    for (const name of splitFsPath(path)) current = await current.getDirectoryHandle(name)
    return current
  }

  async function parentEntry(target: FileRef, mutating = false): Promise<{ parent: DirectoryHandle, name: string }> {
    const path = checkedPath(target)
    const name = basenameFsPath(path)
    checkName(name)
    const root = await rootFor(target.mountId, mutating)
    return { parent: await directory(root, dirnameFsPath(path)), name }
  }

  async function withErrors<T>(target: FileRef, operation: () => Promise<T>): Promise<T> {
    try {
      return await operation()
    } catch (error) {
      throw mapFileSystemError(error, target.path)
    }
  }

  /** ファイル情報つきで指定ディレクトリを一覧する。 */
  async function listDirectory(target: FileRef, options?: { signal: AbortSignal, batch?: (entries: FileSystemEntry[]) => Promise<void> }): Promise<FileSystemEntry[]> {
    return await withErrors(target, async () => {
      const base = checkedPath(target)
      const handle = await directory(await rootFor(target.mountId), base)
      const entries: FileSystemEntry[] = []
      const batch: FileSystemEntry[] = []
      const jobs: (() => Promise<void>)[] = []
      async function flush() {
        await Promise.all(jobs.splice(0).map(read => read()))
        options?.signal.throwIfAborted()
        if (options?.batch && batch.length >= 128) await options.batch(batch.splice(0))
      }
      for await (const [name, child] of handle.entries()) {
        options?.signal.throwIfAborted()
        const path = base === '/' ? '/' + name : base + '/' + name
        const entry: FileSystemEntry = { mountId: target.mountId, path, name, kind: child.kind }
        if (child.kind === 'file') {
          jobs.push(() => (child as FileSystemFileHandle).getFile().then((file) => {
            if (file.type) entry.mime = file.type
            entry.size = file.size
            entry.lastModified = file.lastModified
          }))
        }
        if (options?.batch) batch.push(entry)
        else entries.push(entry)
        if (jobs.length >= 4 || batch.length >= 128) await flush()
      }
      await flush()
      if (options?.batch && batch.length) await options.batch(batch)
      return entries.sort((a, b) => a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'directory' ? -1 : 1)
    })
  }

  /** 内容を読まずに対象の種別とブラウザが提供するメタデータを取得する。 */
  async function stat(target: FileRef): Promise<FileSystemEntry> {
    return await withErrors(target, async () => {
      const path = checkedPath(target)
      if (path === '/') {
        await rootFor(target.mountId)
        return { ...target, path, kind: 'directory', name: '' }
      }
      const { parent, name } = await parentEntry(target)
      const handle = await findEntry(parent, name)
      if (!handle) throw new DesktopFileSystemError('NOT_FOUND', 'Entry does not exist', path)
      const entry: FileSystemEntry = { ...target, path, name, kind: handle.kind }
      if (handle.kind === 'file') {
        const file = await (handle as FileSystemFileHandle).getFile()
        if (file.type) entry.mime = file.type
        entry.size = file.size
        entry.lastModified = file.lastModified
      }
      return entry
    })
  }

  /** 指定されたファイルをブラウザの File として読む。 */
  async function readFileBlob(target: FileRef): Promise<File> {
    return await withErrors(target, async () => {
      const { parent, name } = await parentEntry(target)
      const handle = await parent.getFileHandle(name)
      return await handle.getFile()
    })
  }

  /** 指定されたファイルをテキストとして読む。 */
  async function readTextFile(target: FileRef): Promise<string> {
    return await withErrors(target, async () => (await readFileBlob(target)).text())
  }

  /** ファイルを作成し、明示上書き時に既存内容を更新する。 */
  async function writeFile(
    target: FileRef,
    content: string | Blob | ReadableStream<Uint8Array>,
    options: FileWriteOptions = {}
  ): Promise<void> {
    await serialize(() => withErrors(target, async () => {
      const ref = { ...target, path: checkedPath(target) }
      const { parent, name } = await parentEntry(ref, true)
      const kind = await writeEntry(parent, name, content, options)
      emit({ kind, target: ref, ...(options.writeId ? { writeId: options.writeId } : {}) })
    }))
  }

  /** テキストファイルを書き込む。 */
  async function writeTextFile(target: FileRef, content: string, options?: FileWriteOptions): Promise<void> {
    await writeFile(target, content, options)
  }

  /** 指定された階層を作成し、新規エントリーを通知する。 */
  async function mkdir(target: FileRef, recursive = true, exclusive = false): Promise<void> {
    await serialize(() => withErrors(target, async () => {
      const path = checkedPath(target)
      let current = await rootFor(target.mountId, true)
      let currentPath = '/'
      const normalized = recursive ? path : '/' + basenameFsPath(path)
      if (!recursive) {
        currentPath = dirnameFsPath(path)
        current = await directory(current, currentPath)
      }
      for (const name of splitFsPath(normalized)) {
        checkName(name)
        const existing = await findEntry(current, name)
        currentPath = joinFsPath(currentPath, name)
        if (exclusive && existing && currentPath === path) {
          throw new DesktopFileSystemError('ALREADY_EXISTS', 'Destination already exists', path)
        }
        const next = await current.getDirectoryHandle(name, { create: true })
        if (!existing) emit({ kind: 'create', target: { ...target, path: currentPath } })
        current = next
      }
    }))
  }

  /** 空ファイルを作成する。既存ファイルのデータは保持する。 */
  async function touch(target: FileRef): Promise<void> {
    try {
      await writeTextFile(target, '')
    } catch (error) {
      if (mapFileSystemError(error).code !== 'ALREADY_EXISTS') throw error
      await withErrors(target, async () => {
        const { parent, name } = await parentEntry(target)
        await parent.getFileHandle(name)
      })
    }
  }

  /** ルートを保護し、明示されたエントリーを削除する。 */
  async function deleteEntry(target: FileRef, recursive = false): Promise<void> {
    await serialize(() => withErrors(target, async () => {
      const ref = { ...target, path: checkedPath(target) }
      assertNotRoot(ref)
      const { parent, name } = await parentEntry(ref, true)
      await parent.removeEntry(name, { recursive })
      emit({ kind: 'delete', target: ref })
    }))
  }

  /** 不在だけを false として扱い、権限エラーは呼び出し元へ伝える。 */
  async function exists(target: FileRef): Promise<boolean> {
    try {
      if (checkedPath(target) === '/') return !!(await rootFor(target.mountId))
      const { parent, name } = await parentEntry(target)
      return !!(await findEntry(parent, name))
    } catch (error) {
      const failure = mapFileSystemError(error, target.path)
      if (failure.code === 'NOT_FOUND') return false
      throw failure
    }
  }

  async function transfer(
    source: FileRef,
    destination: FileRef,
    kind: 'copy' | 'move' | 'rename',
    options: FileTransferOptions
  ): Promise<void> {
    await serialize(() => withErrors(destination, async () => {
      const from = { ...source, path: checkedPath(source) }
      const to = { ...destination, path: checkedPath(destination) }
      assertNotRoot(from)
      assertNotRoot(to)
      options.signal?.throwIfAborted()
      const { parent: sourceParent, name: sourceName } = await parentEntry(from, kind !== 'copy')
      const entry = await findEntry(sourceParent, sourceName)
      if (!entry) throw new DesktopFileSystemError('NOT_FOUND', 'Source does not exist', from.path)
      let targetParent = await rootFor(to.mountId, true)
      const targetName = basenameFsPath(to.path)
      const parentNames = splitFsPath(dirnameFsPath(to.path))
      checkName(targetName)
      let level = 0
      let parentPath = '/'
      for (const name of parentNames) {
        checkName(name)
        const child = await findEntry(targetParent, name)
        if (!child) break
        if (child.kind !== 'directory') throw new DesktopFileSystemError('NOT_DIRECTORY', 'Destination parent is a file', to.path)
        targetParent = child as DirectoryHandle
        parentPath = joinFsPath(parentPath, name)
        level += 1
      }
      const existing = level === parentNames.length ? await findEntry(targetParent, targetName) : undefined
      await validateTransfer(entry, targetParent, existing, to.path, options)
      for (const name of parentNames.slice(level)) {
        options.signal?.throwIfAborted()
        targetParent = await targetParent.getDirectoryHandle(name, { create: true })
        parentPath = joinFsPath(parentPath, name)
        emit({ kind: 'create', target: { ...to, path: parentPath } })
      }

      let bytes = 0
      async function copyChild(handle: FileSystemHandle, parent: DirectoryHandle, name: string, target: FileRef): Promise<void> {
        options.signal?.throwIfAborted()
        checkName(name)
        const previous = await findEntry(parent, name)
        if (handle.kind === 'directory') {
          if (previous && !options.overwrite) {
            throw new DesktopFileSystemError('ALREADY_EXISTS', 'Destination already exists', target.path)
          }
          const output = await parent.getDirectoryHandle(name, { create: true })
          if (!previous) emit({ kind: 'create', target })
          for await (const [childName, child] of (handle as DirectoryHandle).entries()) {
            await copyChild(child, output, childName, { ...target, path: joinFsPath(target.path, childName) })
          }
        } else {
          const input = await (handle as FileSystemFileHandle).getFile()
          const event = await writeEntry(parent, name, input, {
            ...options,
            onProgress: transferred => options.onProgress?.(bytes + transferred)
          })
          bytes += input.size
          emit({ kind: event, target })
        }
      }

      await copyChild(entry, targetParent, targetName, to)
      if (kind !== 'copy') {
        options.signal?.throwIfAborted()
        await sourceParent.removeEntry(sourceName, { recursive: entry.kind === 'directory' })
        emit({ kind, source: from, target: to })
      }
    }))
  }

  /** エントリーを明示された別の参照へ複製する。 */
  async function copy(source: FileRef, target: FileRef, options: FileTransferOptions = {}): Promise<void> {
    await transfer(source, target, 'copy', options)
  }

  /** 宛先の書き込み確定後にだけ移動元を削除する。 */
  async function move(source: FileRef, target: FileRef, options: FileTransferOptions = {}): Promise<void> {
    await transfer(source, target, 'move', options)
  }

  /** 一つのエントリーを同じ親ディレクトリ内で改名する。 */
  async function rename(source: FileRef, name: string): Promise<void> {
    checkName(name)
    await transfer(source, { ...source, path: joinFsPath(dirnameFsPath(source.path), name) }, 'rename', {})
  }

  /** 内蔵ドライブのファイルサイズを非同期で集計する。 */
  async function measureDrive(mountId: string, signal?: AbortSignal): Promise<number> {
    if (registeredMount(mountId).kind !== 'internal') {
      throw new DesktopFileSystemError('INVALID_PATH', 'Only internal drives can be measured', mountId)
    }
    return await withErrors({ mountId, path: '/' }, async () => {
      let bytes = 0
      const dirs = [await rootFor(mountId)]
      for (let dir = dirs.pop(); dir; dir = dirs.pop()) {
        for await (const [, handle] of dir.entries()) {
          signal?.throwIfAborted()
          if (handle.kind === 'directory') dirs.push(handle as DirectoryHandle)
          else bytes += (await (handle as FileSystemFileHandle).getFile()).size
        }
      }
      return bytes
    })
  }

  /** 変更通知の購読を開始し、解除関数を返す。 */
  function subscribe(listener: (change: FileSystemChange) => void): () => void {
    subscribers.add(listener)
    return () => {
      subscribers.delete(listener)
    }
  }

  return {
    mounts, isRestored, isRequesting, isOpfsSupported, isExternalSupported, internalError, externalError, persistence,
    restoreMounts, refreshPersistence, requestPersistence, estimateStorage, createDrive, renameDrive, addMount,
    requestMountPermission, removeMount, listDirectory, stat, readFileBlob, readTextFile, writeFile, writeTextFile, mkdir, touch,
    deleteEntry, exists, copy, move, rename, measureDrive, subscribe
  }
})

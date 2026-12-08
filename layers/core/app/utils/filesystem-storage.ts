import type { DirectoryHandle } from './filesystem-types'

/** 既存 IndexedDB と互換性のある外部マウントレコード。 */
export interface ExternalMountRecord {
  id: string
  name: string
  handle: DirectoryHandle
  createdAt: number
  updatedAt: number
}

/** ハンドルは OPFS から復元し、表示名と作成・削除状態を別に保存する。 */
export interface InternalDriveRecord {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  status: 'creating' | 'ready' | 'deleting'
}

/** 標準ドライブを指す安定した ID。 */
export const DEFAULT_MOUNT_ID = 'txunos-default'

const DRIVE_PREFIX = 'opfs-drive:'
const PERSIST_KEY = 'opfs-persist-requested'
const OPFS_NAMESPACE = 'txunos-filesystem'
const EXTERNAL_STORE = 'mounts'
const STATE_STORE = 'state'

/** TxunOS 専用 OPFS 名前空間を取得する。 */
export async function openOpfsNamespace(): Promise<DirectoryHandle> {
  const root = await navigator.storage.getDirectory() as DirectoryHandle
  return root.getDirectoryHandle(OPFS_NAMESPACE, { create: true })
}

async function withStore<T>(
  name: string,
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('txunos-filesystem', 1)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore(EXTERNAL_STORE, { keyPath: 'id' })
      db.createObjectStore(STATE_STORE, { keyPath: 'key' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(name, mode)
      const request = operation(tx.objectStore(name))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error ?? request.error)
      tx.onerror = () => reject(tx.error ?? request.error)
    })
  } finally {
    db.close()
  }
}

/** 以前のバージョンで登録した外部マウントを読み込む。 */
export function loadExternalMounts(): Promise<ExternalMountRecord[]> {
  return withStore(EXTERNAL_STORE, 'readonly', store => store.getAll())
}

/** 外部マウントを既存の形式で保存する。 */
export async function saveExternalMount(record: ExternalMountRecord): Promise<void> {
  await withStore(EXTERNAL_STORE, 'readwrite', store => store.put(record))
}

/** 外部マウントの登録だけを解除する。 */
export async function deleteExternalMount(id: string): Promise<void> {
  await withStore(EXTERNAL_STORE, 'readwrite', store => store.delete(id))
}

/** 内蔵ドライブのカタログを読み込む。 */
export async function loadInternalDrives(): Promise<InternalDriveRecord[]> {
  const rows: { key: string, value: InternalDriveRecord }[] = await withStore(STATE_STORE, 'readonly', store =>
    store.getAll(IDBKeyRange.bound(DRIVE_PREFIX, `${DRIVE_PREFIX}\uffff`)))
  return rows.map(row => row.value)
}

/** 内蔵ドライブの状態を永続化する。 */
export async function saveInternalDrive(record: InternalDriveRecord): Promise<void> {
  await withStore(STATE_STORE, 'readwrite', store => store.put({ key: DRIVE_PREFIX + record.id, value: record }))
}

/** 操作前に内蔵ドライブが別のブラウザタブで削除されていないか確認する。 */
export async function loadInternalDrive(id: string): Promise<InternalDriveRecord | undefined> {
  const row = await withStore(STATE_STORE, 'readonly', store => store.get(DRIVE_PREFIX + id))
  return row?.value
}

/** 削除済み内蔵ドライブのレコードを片付ける。 */
export async function deleteInternalDrive(id: string): Promise<void> {
  await withStore(STATE_STORE, 'readwrite', store => store.delete(DRIVE_PREFIX + id))
}

/** 初回の自動永続化要求を登録する。 */
export async function registerInitialPersistRequest(): Promise<boolean> {
  let first = false
  await withStore(STATE_STORE, 'readwrite', (store) => {
    const request = store.get(PERSIST_KEY)
    request.onsuccess = () => {
      first = !request.result
      if (first) store.put({ key: PERSIST_KEY, value: true })
    }
    return request
  })
  return first
}

/** 既存の state ストアから指定した設定だけを取得する。 */
export async function loadFilesystemState<T>(key: string): Promise<T | undefined> {
  if (typeof indexedDB === 'undefined') return
  const row = await withStore(STATE_STORE, 'readonly', store => store.get(key))
  return row?.value as T | undefined
}

/** 同じ IndexedDB トランザクション内で設定を読み、更新する。 */
export async function updateFilesystemState<T>(key: string, update: (previous: T | undefined) => T): Promise<T> {
  if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is not available')
  let value!: T
  await withStore(STATE_STORE, 'readwrite', (store) => {
    const request = store.get(key)
    request.onsuccess = () => {
      value = update(request.result?.value as T | undefined)
      store.put({ key, value })
    }
    return request
  })
  return value
}

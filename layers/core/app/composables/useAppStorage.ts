import { storageBlocked, resetting, resetToken } from '../utils/reset-gate'

type Area = 'data' | 'cache'
type Change = { key: string, value?: unknown, expected?: unknown }
type Stored = { key: string, value: unknown, bytes: number, metadata?: unknown, accessed: number }
const connections = new WeakMap<IDBFactory, Promise<IDBDatabase>>()

function database() {
  if (!globalThis.indexedDB) throw new DOMException('IndexedDB unavailable', 'NotSupportedError')
  let connection = connections.get(indexedDB)
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('txunos-app-storage', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('records')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => {
        connections.delete(indexedDB)
        reject(request.error)
      }
    })
    connections.set(indexedDB, connection)
  }
  return connection
}

function request<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => Promise<T>) {
  const db = await database()
  const tx = db.transaction('records', mode)
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'))
  })
  try {
    const value = await action(tx.objectStore('records'))
    await done
    return value
  } catch (error) {
    try {
      tx.abort()
    } catch {
      /* Already aborted */
    }
    await done.catch(() => {})
    throw error
  }
}

async function hash(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function storageLock<T>(name: string, operation: () => Promise<T>): Promise<T> {
  return globalThis.navigator?.locks ? navigator.locks.request('txun:' + name, operation) : operation()
}

const listeners = new Set<(id: string, area: Area) => void>()
const channel
  = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('txun-storage') : undefined
const generations = new Map<string, string>()
function notify(id: string, area: Area, token: string) {
  const key = JSON.stringify([id, area])
  if (generations.get(key) === token) return
  generations.set(key, token)
  for (const listener of listeners) {
    try {
      listener(id, area)
    } catch (error) {
      console.error('Storage reset listener failed', error)
    }
  }
}
if (channel) channel.onmessage = e => notify(e.data.id, e.data.area, e.data.token)

/** 同一タブと別タブでの領域削除を購読し、解除関数を返す。 */
export function onStorageClear(listener: (id: string, area: Area) => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** アプリごとの JSON とバイナリ領域。非同期処理を開始する前に取得する。 */
export function useAppStorage(appId: string, area: Area = 'data') {
  if (!appId || appId.startsWith('@system/')) throw new TypeError('Invalid app id')
  return storageArea(appId, area)
}

export async function reconcileReset(id: string, token: string) {
  const generation = await run('readonly', store => request(store.get(JSON.stringify([id, 'data']))))
  if (generation === token) notify(id, 'data', token)
}

/** Reserved for OS services, outside the app list. */
export function storageArea(appId: string, area: Area, owner?: string) {
  const ns = JSON.stringify([appId, area])
  const prefix = ns + ':'
  const guarded = !appId.startsWith('@system/')
  const blockedAtCreation = guarded && storageBlocked(appId)
  const version = generations.get(ns)
  function allowed() {
    if (!guarded) return
    if (owner ? resetToken(appId) !== owner : blockedAtCreation || storageBlocked(appId) || generations.get(ns) !== version)
      throw new DOMException('Storage reset', 'AbortError')
  }
  const epoch = () => run('readonly', store => request(store.get(ns)))
  // Bind this handle to the generation at acquisition, including outstanding downloads.
  const initial = globalThis.indexedDB ? epoch() : undefined
  void initial?.catch(() => {})
  async function check(store: IDBObjectStore) {
    allowed()
    if ((await request(store.get(ns))) !== (await initial)) throw new DOMException('Storage cleared', 'AbortError')
  }
  async function loadState<T>(key: string): Promise<T | null> {
    const result = await run('readonly', async store => (await request(store.get(prefix + 'r' + key)))?.value ?? null)
    if (guarded && area === 'data') allowed()
    return result
  }
  async function rows(kind: string) {
    const start = prefix + kind
    const end = prefix + String.fromCharCode(kind.charCodeAt(0) + 1)
    return run('readonly', async (store): Promise<Stored[]> => {
      if (globalThis.IDBKeyRange) return request(store.getAll(IDBKeyRange.bound(start, end, false, true)))
      const keys = await request(store.getAllKeys())
      return Promise.all(keys.filter(key => String(key).startsWith(start)).map(key => request(store.get(key))))
    })
  }
  async function entries<T>(startsWith = ''): Promise<[string, T][]> {
    const records = await rows('r')
    if (guarded && area === 'data') allowed()
    return records.filter(r => r.key.startsWith(startsWith)).map(r => [r.key, r.value as T])
  }
  async function transaction(changes: Change[]) {
    const prepared = changes.map(({ key, value }) => {
      if (value === undefined) return
      const json = JSON.stringify(value)
      return { key, value: JSON.parse(json), bytes: new TextEncoder().encode(json).length }
    })
    await initial
    await run('readwrite', async (store) => {
      await check(store)
      for (const change of changes) {
        if ('expected' in change) {
          const current = await request(store.get(prefix + 'r' + change.key))
          if (JSON.stringify(current?.value) !== JSON.stringify(change.expected))
            throw new DOMException('Record changed', 'AbortError')
        }
      }
      changes.forEach(({ key }, i) => {
        const row = prepared[i]
        if (row) store.put(row, prefix + 'r' + key)
        else store.delete(prefix + 'r' + key)
      })
    })
  }
  async function root() {
    if (!navigator.storage?.getDirectory) throw new DOMException('OPFS unavailable', 'NotSupportedError')
    return (await navigator.storage.getDirectory()).getDirectoryHandle('txunos-app-storage', { create: true })
  }
  async function directory(create = false) {
    return (await root()).getDirectoryHandle(await hash(ns), { create })
  }
  async function blobRecord(key: string) {
    const row = await run('readonly', store => request(store.get(prefix + 'b' + key)))
    if (!row) return null
    const file = await (await (await directory()).getFileHandle(row.value)).getFile()
    if (guarded && area === 'data') allowed()
    return { file, metadata: row.metadata, accessed: row.accessed }
  }
  async function readBlob(key: string) {
    return (await blobRecord(key))?.file ?? null
  }
  async function touchBlob(key: string) {
    await run('readwrite', async (store) => {
      await check(store)
      const row = await request(store.get(prefix + 'b' + key))
      if (row) store.put({ ...row, accessed: Date.now() }, prefix + 'b' + key)
    })
  }
  async function writeStream(
    key: string,
    stream: ReadableStream<Uint8Array> | null,
    signal?: AbortSignal,
    metadata?: unknown
  ) {
    return storageLock(ns, async () => {
      await initial
      const id = prefix + 'b' + key
      const previous = await run('readonly', async (store) => {
        await check(store)
        return request(store.get(id))
      })
      if (!stream && !previous) return
      const dir = await directory(true)
      const name = crypto.randomUUID()
      try {
        let bytes = 0
        if (stream) {
          const file = await dir.getFileHandle(name, { create: true })
          await stream.pipeTo(await file.createWritable(), { signal })
          bytes = (await file.getFile()).size
        }
        signal?.throwIfAborted()
        await run('readwrite', async (store) => {
          await check(store)
          if (stream) store.put({ key, value: name, bytes, metadata, accessed: Date.now() }, id)
          else store.delete(id)
        })
      } catch (error) {
        if (stream) await dir.removeEntry(name).catch(() => {})
        throw error
      }
      if (previous)
        await dir.removeEntry(previous.value).catch((e) => {
          if (e.name !== 'NotFoundError') throw e
        })
    })
  }
  async function usage() {
    const all = await Promise.all([rows('r'), rows('b')])
    return all.flat().reduce((bytes, row) => bytes + row.bytes, 0)
  }
  async function clear() {
    await storageLock(ns, async () => {
      allowed()
      if (guarded && !owner && resetting(appId)) throw new DOMException('Storage reset', 'AbortError')
      const token = owner ?? crypto.randomUUID()
      if (typeof globalThis.navigator?.storage?.getDirectory === 'function') {
        await (await root()).removeEntry(await hash(ns), { recursive: true }).catch((e) => {
          if (e.name !== 'NotFoundError') throw e
        })
      } else if ((await rows('b')).length) throw new DOMException('OPFS unavailable', 'NotSupportedError')
      await run('readwrite', async (store) => {
        if (globalThis.IDBKeyRange) store.delete(IDBKeyRange.bound(prefix, ns + ';', false, true))
        else for (const key of await request(store.getAllKeys())) if (String(key).startsWith(prefix)) store.delete(key)
        store.put(token, ns)
      })
      notify(appId, area, token)
      channel?.postMessage({ id: appId, area, token })
    })
  }
  return {
    loadState,
    entries,
    transaction,
    blobRecord,
    touchBlob,
    blobs: () => rows('b'),
    usage,
    clear,
    writeStream,
    readBlob,
    deleteBlob: (key: string) => writeStream(key, null),
    saveState: (key: string, value: unknown) => transaction([{ key, value }]),
    deleteState: (key: string) => transaction([{ key }])
  }
}

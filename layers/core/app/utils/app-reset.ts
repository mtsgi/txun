import type { useDesktopStore } from '../stores/desktop'
import { storageArea, storageLock, reconcileReset } from '../composables/useAppStorage'
import { duringClose, preparing, holdReset, releaseReset, resetPrefix, resetToken } from './reset-gate'

type Desktop = ReturnType<typeof useDesktopStore>
export type StorageStopHook = (scopeId: string, token: string, desktop: Desktop) => Promise<boolean>

const prefix = 'txun:desktop:'
const stopHooks = new Set<StorageStopHook>()
let bus: BroadcastChannel | undefined
let client = ''
let registered = false

/** 共有ストレージ削除時に追加の停止処理・終了ガードを参加させるフックを登録する。 */
export function registerStorageStopHook(hook: StorageStopHook): () => void {
  stopHooks.add(hook)
  return () => {
    stopHooks.delete(hook)
  }
}

async function stopScope(desktop: Desktop, scopeId: string, relatedAppIds: readonly string[], token: string) {
  const targetApps = new Set([scopeId, ...relatedAppIds])
  const ids = desktop.windows.filter(w => targetApps.has(w.appId)).map(w => w.id)
  return duringClose(scopeId, token, async () => {
    if (ids.length) {
      const closed = (await desktop.closeWindows(ids)) && !desktop.windows.some(w => targetApps.has(w.appId))
      if (!closed) return false
    }
    for (const hook of stopHooks) {
      const ok = await hook(scopeId, token, desktop).catch(() => false)
      if (!ok) return false
    }
    return true
  })
}

const observed = new Set<string>()
function observe(id: string) {
  const token = resetToken(id)
  if (!token || observed.has(token)) return
  observed.add(token)
  holdReset(id, token)
  // Also runs after a crash. Read the committed generation under the same lock
  // before allowing a peer to use its in-memory state again.
  void storageLock('reset:' + id, async () => {
    try {
      await reconcileReset(id, token)
    } finally {
      releaseReset(id, token)
      observed.delete(token)
    }
  }).catch(console.error)
}

// Enrol before app:mounted. Either the initiator sees this lease or this
// document sees the gate. New documents have no existing windows to close.
export async function registerDesktop(desktop: Desktop) {
  if (!globalThis.navigator?.locks?.query || !globalThis.BroadcastChannel) return
  client = crypto.randomUUID()
  bus = new BroadcastChannel('txun:desktop-reset')
  bus.onmessage = async ({ data }) => {
    if (data.kind !== 'stop' || resetToken(data.id) !== data.token) return
    observe(data.id)
    const related = Array.isArray(data.relatedAppIds) ? data.relatedAppIds.filter((x: unknown): x is string => typeof x === 'string') : []
    const ok = await stopScope(desktop, data.id, related, data.token).catch(() => false)
    bus?.postMessage({ kind: 'ack', token: data.token, client, ok })
  }
  window.addEventListener('storage', ({ key, newValue }) => {
    if (key?.startsWith(resetPrefix) && newValue) observe(key.slice(resetPrefix.length))
  })
  await new Promise<void>((resolve, reject) => {
    void navigator.locks.request(prefix + client, () => {
      resolve()
      return new Promise<void>(() => {})
    }).catch(reject)
  })
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (!key?.startsWith(resetPrefix)) continue
    observe(key.slice(resetPrefix.length))
  }
  registered = true
}

/** 任意のストレージ領域を、全タブの関連ウィンドウと停止フックの同意後に安全消去する。 */
export async function resetStorageScope(desktop: Desktop, scopeId: string, relatedAppIds: readonly string[] = []): Promise<boolean> {
  if (!scopeId || scopeId.startsWith('@system/')) return false
  if (!registered || !bus || !globalThis.BroadcastChannel || !globalThis.navigator?.locks?.query
    || !navigator.locks.request || !globalThis.localStorage || resetToken(scopeId)) return false
  const channel = bus
  const related = [...new Set(relatedAppIds.filter(id => id && !id.startsWith('@system/')))]
  return storageLock('reset:' + scopeId, async () => {
    const token = crypto.randomUUID()
    let timer: ReturnType<typeof setTimeout> | undefined
    let handler: ((e: MessageEvent) => void) | undefined
    try {
      localStorage.setItem(resetPrefix + scopeId, 'prepare:' + token)
      if (resetToken(scopeId) !== token) return false
      holdReset(scopeId, token)
      if (!(await stopScope(desktop, scopeId, related, token))) return false
      const { held } = await navigator.locks.query()
      if (!held?.some(lock => lock.name === prefix + client)) return false
      const peers = new Set(held.flatMap(({ name }) =>
        name?.startsWith(prefix) && name !== prefix + client ? [name.slice(prefix.length)] : []))
      if (peers.size) {
        const agreed = await new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), 60000)
          handler = ({ data }) => {
            if (data.kind !== 'ack' || data.token !== token || !peers.delete(data.client)) return
            if (!data.ok || !peers.size) resolve(data.ok)
          }
          channel.addEventListener('message', handler)
          channel.postMessage({ kind: 'stop', id: scopeId, relatedAppIds: related, token })
        })
        if (!agreed) return false
      }
      // All guards have committed. Close the persistence gate before checking
      // writers. clear() also serializes on the namespace lock and IDB transaction.
      if (!preparing(scopeId, token)) return false
      localStorage.setItem(resetPrefix + scopeId, token)
      // An unbounded OPFS stream may own the namespace lock. Do not wait
      // forever or delete the previous file underneath that writer.
      if ((await navigator.locks.query()).held?.some(lock => lock.name === 'txun:' + JSON.stringify([scopeId, 'data']))) return false
      await storageArea(scopeId, 'data', token).clear()
      return true
    } finally {
      clearTimeout(timer)
      if (handler) channel.removeEventListener('message', handler)
      releaseReset(scopeId, token)
    }
  })
}

export async function resetApp(desktop: Desktop, id: string) {
  return resetStorageScope(desktop, id)
}

export function legacyKey(key: string) {
  return (
    [
      'sticky-notes',
      'calendar-events',
      'clipboard-history',
      'screen-time',
      'whiteboard',
      'text-editor:preferences:v1'
    ].includes(key) || /^(browser-(bookmarks|settings)-window-|file-dialog:recent-directory:).+/.test(key)
  )
}

async function visitLegacy(name: string, storeName: string, remove: boolean) {
  const db = await new Promise<IDBDatabase | undefined>((resolve, reject) => {
    const req = indexedDB.open(name)
    req.onupgradeneeded = () => req.transaction?.abort()
    req.onerror = () => (req.error?.name === 'AbortError' ? resolve(undefined) : reject(req.error))
    req.onsuccess = () => resolve(req.result)
  })
  if (!db) return false
  try {
    if (!db.objectStoreNames.contains(storeName)) return false
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(storeName, remove ? 'readwrite' : 'readonly')
      let found = false
      tx.onabort = () => reject(tx.error)
      tx.oncomplete = () => resolve(found)
      const cursor = tx.objectStore(storeName).openCursor()
      cursor.onsuccess = () => {
        const row = cursor.result
        if (!row) return
        if (storeName !== 'desktop' || legacyKey(String(row.key))) {
          found = true
          if (!remove) return
          row.delete()
        }
        row.continue()
      }
    })
  } finally {
    db.close()
  }
}

export async function retireLegacy(base: string, warn: () => Promise<void>) {
  return storageLock('legacy', async () => {
    const system = storageArea('@system/upgrade', 'data')
    if (await system.loadState(base)) return
    const stores = [
      ['txunos', 'desktop'],
      ['txun-text-editor', 'sessions'],
      ['txun-developer-docs:' + base, 'editions']
    ] as const
    const keys = ['file-manager-favorites', 'file-manager-favorites-v2']
    const found = await Promise.all(stores.map(([db, store]) => visitLegacy(db, store, false)))
    if (found.some(Boolean) || keys.some(key => localStorage.getItem(key) !== null)) {
      await warn()
      for (const [db, store] of stores) await visitLegacy(db, store, true)
      for (const key of keys) localStorage.removeItem(key)
    }
    sessionStorage.removeItem('txun:text-editor:previous-session')
    await system.saveState(base, true)
  })
}

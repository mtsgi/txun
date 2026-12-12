import type { useDesktopStore } from '../stores/desktop'
import { storageArea, storageLock, reconcileReset } from '../composables/useAppStorage'
import { duringClose, preparing, holdReset, releaseReset, resetPrefix, resetToken } from './reset-gate'

type Desktop = ReturnType<typeof useDesktopStore>
const prefix = 'txun:desktop:'
let bus: BroadcastChannel | undefined
let client = ''
let registered = false

async function stop(desktop: Desktop, id: string, token: string) {
  const ids = desktop.windows.filter(w => w.appId === id).map(w => w.id)
  return !ids.length || duringClose(id, token, async () => (await desktop.closeWindows(ids)) && !desktop.windows.some(w => w.appId === id))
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
    const ok = await stop(desktop, data.id, data.token).catch(() => false)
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

export async function resetApp(desktop: Desktop, id: string) {
  if (!id || id.startsWith('@system/')) return false
  if (!registered || !bus || !globalThis.BroadcastChannel || !globalThis.navigator?.locks?.query
    || !navigator.locks.request || !globalThis.localStorage || resetToken(id)) return false
  const channel = bus
  return storageLock('reset:' + id, async () => {
    const token = crypto.randomUUID()
    let timer: ReturnType<typeof setTimeout> | undefined
    let handler: ((e: MessageEvent) => void) | undefined
    try {
      localStorage.setItem(resetPrefix + id, 'prepare:' + token)
      if (resetToken(id) !== token) return false
      holdReset(id, token)
      if (!(await stop(desktop, id, token))) return false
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
          channel.postMessage({ kind: 'stop', id, token })
        })
        if (!agreed) return false
      }
      // All guards have committed. Close the persistence gate before checking
      // writers. clear() also serializes on the namespace lock and IDB transaction.
      if (!preparing(id, token)) return false
      localStorage.setItem(resetPrefix + id, token)
      // An unbounded OPFS stream may own the namespace lock. Do not wait
      // forever or delete the previous file underneath that writer.
      if ((await navigator.locks.query()).held?.some(lock => lock.name === 'txun:' + JSON.stringify([id, 'data']))) return false
      await storageArea(id, 'data', token).clear()
      return true
    } finally {
      clearTimeout(timer)
      if (handler) channel.removeEventListener('message', handler)
      releaseReset(id, token)
    }
  })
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

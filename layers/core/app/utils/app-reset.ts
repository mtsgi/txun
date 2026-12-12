import type { useDesktopStore } from '../stores/desktop'
import { storageArea, storageLock, useAppStorage } from '../composables/useAppStorage'

type Desktop = ReturnType<typeof useDesktopStore>
export const blockedApps = new Set<string>()
const prefix = 'txun:desktop:'
let bus: BroadcastChannel | undefined
let client = ''

async function stop(desktop: Desktop, id: string) {
  blockedApps.add(id)
  const ids = desktop.windows.filter(w => w.appId === id).map(w => w.id)
  return !ids.length || ((await desktop.closeWindows(ids)) && !desktop.windows.some(w => w.appId === id))
}

// Held Web Locks identify live tabs. Missing acknowledgments fail closed.
export function registerDesktop(desktop: Desktop) {
  if (!navigator.locks || !globalThis.BroadcastChannel) return
  client = crypto.randomUUID()
  bus = new BroadcastChannel('txun:desktop-reset')
  void navigator.locks.request(prefix + client, () => new Promise<void>(() => {}))
  bus.onmessage = async ({ data }) => {
    if (data.kind === 'release') blockedApps.delete(data.id)
    if (data.kind !== 'stop') return
    const ok = await stop(desktop, data.id).catch(() => false)
    bus?.postMessage({ kind: 'ack', token: data.token, client, ok })
    if (blockedApps.has(data.id)) {
      // Also release if the initiating tab went away.
      void storageLock('reset', async () => {
        blockedApps.delete(data.id)
      })
    }
  }
}

export async function resetApp(desktop: Desktop, id: string) {
  return storageLock('reset', async () => {
    const token = crypto.randomUUID()
    let timer: ReturnType<typeof setTimeout> | undefined
    let handler: ((e: MessageEvent) => void) | undefined
    try {
      if (!(await stop(desktop, id))) return false
      if (bus) {
        const held = (await navigator.locks.query()).held ?? []
        const peers = new Set(
          held
            .map(lock => lock.name)
            .filter(name => name?.startsWith(prefix) && name !== prefix + client)
            .map(name => name!.slice(prefix.length))
        )
        if (
          peers.size
          && !(await new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(false), 60000)
            handler = ({ data }) => {
              if (data.kind !== 'ack' || data.token !== token || !peers.delete(data.client)) return
              if (!data.ok || !peers.size) resolve(data.ok)
            }
            bus!.addEventListener('message', handler)
            bus!.postMessage({ kind: 'stop', id, token })
          }))
        )
          return false
      }
      await useAppStorage(id).clear()
      return true
    } finally {
      clearTimeout(timer)
      if (handler) bus?.removeEventListener('message', handler)
      blockedApps.delete(id)
      bus?.postMessage({ kind: 'release', id })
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

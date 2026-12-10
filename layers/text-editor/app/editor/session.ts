import type { FileRef, FileVersion } from '#layers/txunos-core/app/utils/filesystem-types'
import type { DecodedText } from './encoding'
import type { ViewPreferences, ViewState } from './document'

export interface SessionDocument {
  id: string
  name: string
  file?: FileRef
  version?: FileVersion
  draft?: DecodedText
}

export interface SessionWindow {
  tabs: { documentId: string, preferences: ViewPreferences, view: ViewState }[]
  active: number
  bounds?: { x: number, y: number, width: number, height: number, virtualDesktopId: string }
}

export interface EditorSession {
  id: string
  schema: 1
  updated: number
  windows: SessionWindow[]
  documents: SessionDocument[]
}

const STORE = 'sessions'
const MARKER = 'txun:text-editor:previous-session'
const leaseName = (id: string) => 'txun:text-editor:session:' + id

export function createSessionStorage() {
  const id = crypto.randomUUID()
  let previous: string | null = null
  let opened: Promise<IDBDatabase> | undefined
  let held: (() => void) | undefined
  const locks = navigator.locks

  try {
    previous = sessionStorage.getItem(MARKER)
    sessionStorage.setItem(MARKER, id)
  } catch {
    // The IndexedDB index also works when the per-tab hint is unavailable.
  }

  const ready = locks?.request(leaseName(id), () => new Promise<void>((resolve) => {
    held = resolve
  }))
  void ready?.catch(() => {})

  function database(): Promise<IDBDatabase> {
    return opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('txun-text-editor', 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    }).catch((error: unknown) => {
      opened = undefined
      throw error
    })
  }

  async function list(): Promise<EditorSession[]> {
    const db = await database()
    const active = await locks?.query().catch(() => undefined)
    const names = new Set(active?.held?.map(lock => lock.name))
    const records = await new Promise<EditorSession[]>((resolve, reject) => {
      const request = db.transaction(STORE).objectStore(STORE).getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    return records.filter(item => item.schema === 1 && item.id !== id && item.windows.length && !names.has(leaseName(item.id)))
      .sort((a, b) => Number(b.id === previous) - Number(a.id === previous) || b.updated - a.updated)
  }

  async function write(session: EditorSession, consume?: EditorSession): Promise<void> {
    const db = await database()
    return new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite')
      const store = transaction.objectStore(STORE)
      transaction.oncomplete = () => resolve()
      transaction.onabort = transaction.onerror = () => reject(transaction.error ?? new Error('Editor session was changed'))
      try {
        if (session.windows.length) store.put(session)
        else store.delete(id)
        if (consume) {
          const source = store.get(consume.id)
          source.onsuccess = () => {
            if ((source.result as EditorSession | undefined)?.updated !== consume.updated) transaction.abort()
            else store.delete(consume.id)
          }
        }
      } catch (error) {
        transaction.abort()
        reject(error)
      }
    })
  }

  async function claim<T>(session: EditorSession, use: (consume?: EditorSession) => Promise<T>): Promise<T | undefined> {
    if (!locks) return use()
    return locks.request(leaseName(session.id), { ifAvailable: true }, async lock => lock ? use(session) : undefined)
  }

  return { id, list, write, claim, release: () => held?.() }
}

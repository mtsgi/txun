import { MemoryDirectory, MemoryFile } from './memory-directory'
import { thumbnailCache, thumbnailLimit } from '../../layers/core/app/utils/thumbnail-cache'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { createPinia, setActivePinia } from 'pinia'
import { useAppStorage } from '../../layers/core/app/composables/useAppStorage'
import { thumbnailKey, useThumbnail } from '../../layers/core/app/composables/useThumbnail'
import { useDesktopStore } from '../../layers/core/app/stores/desktop'
import { useFileSystemStore } from '../../layers/core/app/stores/filesystem'
import { resetApp, retireLegacy } from '../../layers/core/app/utils/app-reset'
import { follow, layout, media, type Library } from '../../layers/gallery/app/catalog'

const entry = { mountId: 'a', path: '/Pictures/a.jpg', kind: 'file' as const, name: 'a.jpg', size: 20, lastModified: 10 }
beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('IDBKeyRange', IDBKeyRange)
  setActivePinia(createPinia())
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('isolates namespaces and refuses stale writes after eviction', async () => {
  const a = useAppStorage('a')
  const other = useAppStorage('a:b')
  const cache = useAppStorage('a', 'cache')
  await a.saveState('same', 'あ')
  await other.saveState('same', 1)
  await cache.saveState('same', 2)
  expect(await a.usage()).toBe(5)
  await useAppStorage('a', 'cache').clear()
  await expect(cache.saveState('same', 3)).rejects.toMatchObject({ name: 'AbortError' })
  expect(await cache.usage()).toBe(0)
  expect(await useAppStorage('a').loadState('same')).toEqual('あ')
  expect(await other.loadState('same')).toBe(1)
  expect(() => useAppStorage('@system/thumbnails')).toThrow()
})

it('compares expected values and rolls back a batch after a competing window saves', async () => {
  const storage = useAppStorage('a')
  await storage.saveState('v', 0)
  const results = await Promise.allSettled(
    [1, 2].map(value =>
      useAppStorage('a').transaction([
        { key: 'v', expected: 0, value },
        { key: String(value), value }
      ])
    )
  )
  expect(results.filter(r => r.status === 'rejected')).toHaveLength(1)
  expect(await storage.entries()).toHaveLength(2)
})

it('honors a guard for every window before clearing and keeps the other app running', async () => {
  const d = useDesktopStore()
  const app = { id: 'a', name: 'A', nameKey: 'a', icon: '', component: 'A', defaultWidth: 400, defaultHeight: 400 }
  const a = d.openWindow(app)
  const b = d.openWindow(app)
  const c = d.openWindow({ ...app, id: 'c' })
  const release = d.registerCloseGuard(b, () => false)
  await useAppStorage('a').saveState('draft', 1)
  expect(await resetApp(d, 'a')).toBe(false)
  expect(d.windows.map(w => w.id)).toEqual([a, b, c])
  expect(await useAppStorage('a').loadState('draft')).toBe(1)
  release()
  expect(await resetApp(d, 'a')).toBe(true)
  expect(d.windows.map(w => w.id)).toEqual([c])
  expect(await useAppStorage('a').usage()).toBe(0)
})

it('retries interrupted legacy cleanup, preserves OS data and never clears new records', async () => {
  const old = new Map([
    ['file-manager-favorites', '[]'],
    ['unrelated', '1']
  ])
  vi.stubGlobal('localStorage', { getItem: (k: string) => old.get(k) ?? null, removeItem: (k: string) => old.delete(k) })
  vi.stubGlobal('sessionStorage', { removeItem: vi.fn() })
  const db = await new Promise<IDBDatabase>((resolve) => {
    const req = indexedDB.open('txunos')
    req.onupgradeneeded = () => req.result.createObjectStore('desktop', { keyPath: 'key' })
    req.onsuccess = () => resolve(req.result)
  })
  const store = db.transaction('desktop', 'readwrite').objectStore('desktop')
  for (const key of [
    'user-settings',
    'intent-preferences',
    'calendar-events',
    'browser-bookmarks-window-123',
    'launcher-folders'
  ])
    store.put({ key })
  await expect(
    retireLegacy('/', async () => {
      throw new Error('interrupted')
    })
  ).rejects.toThrow()
  expect(old.has('file-manager-favorites')).toBe(true)
  const warn = vi.fn(async () => {})
  await retireLegacy('/', warn)
  await useAppStorage('calendar').saveState('events', 9)
  await retireLegacy('/', warn)
  expect(warn).toHaveBeenCalledTimes(1)
  expect(await useAppStorage('calendar').loadState('events')).toBe(9)
  expect([...old.keys()]).toEqual(['unrelated'])
  const keys = db.transaction('desktop').objectStore('desktop').getAllKeys()
  expect(
    await new Promise((resolve) => {
      keys.onsuccess = () => resolve(keys.result)
    })
  ).toEqual(['intent-preferences', 'launcher-folders', 'user-settings'])
  expect((await indexedDB.databases()).map(d => d.name).sort()).toEqual(['txunos', 'txunos-app-storage'])
  db.close()
})

it('normalizes paths, distinguishes drives and versions and follows folder moves only', () => {
  expect(thumbnailKey(entry)).toBe(thumbnailKey({ ...entry, path: '/Pictures/b/../a.jpg' }))
  expect(thumbnailKey(entry)).not.toBe(thumbnailKey({ ...entry, mountId: 'b' }))
  expect(thumbnailKey(entry)).not.toBe(thumbnailKey({ ...entry, size: 30 }))
  const item = media(entry)!
  const lib: Library = {
    roots: [],
    albums: ['Trip'],
    labels: { [item.key]: { favorite: true, tags: ['x'], albums: ['Trip'] } }
  }
  const target = { mountId: 'b', path: '/Album' }
  follow(lib, { kind: 'create', target })
  follow(lib, { kind: 'mount-remove', mountId: 'a' })
  expect(Object.keys(lib.labels)).toEqual([item.key])
  follow(lib, { kind: 'move', source: { mountId: 'a', path: '/Pictures' }, target })
  expect(lib.labels['["b","/Album/a.jpg"]']).toMatchObject({ favorite: true, tags: ['x'], albums: ['Trip'] })
  follow(lib, { kind: 'delete', target })
  expect(lib.labels).toEqual({})
  expect(layout(Array(10000).fill(item), 5, 100, true)).toMatchObject({ height: 200034 })
})

it('coalesces visible requests, caps both lanes and stops hidden work', async () => {
  vi.stubGlobal('document', { hidden: true })
  const read = vi.spyOn(useFileSystemStore(), 'readFileBlob').mockImplementation(() => new Promise(() => {}))
  const service = useThumbnail()
  const ctrl = new AbortController()
  const request = (i: number) =>
    service.request({ ...entry, path: '/image' + i, name: i % 2 ? 'x.webm' : 'x.jpg' }, ctrl.signal)
  const waiting = Array.from({ length: 200 }, (_, i) => request(i))
  expect(service.stats()).toEqual({ image: 0, video: 0, waiting: 160 })
  vi.stubGlobal('document', { hidden: false })
  waiting.push(request(0))
  expect(service.stats()).toEqual({ image: 3, video: 1, waiting: 156 })
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(4))
  ctrl.abort()
  await Promise.all(waiting)
  await vi.waitFor(() => expect(service.stats()).toEqual({ image: 0, video: 0, waiting: 0 }))
})

function installOpfs() {
  const root = new MemoryDirectory('root')
  vi.stubGlobal('navigator', { storage: { getDirectory: async () => root } })
  return root
}

it('preserves the previous stream and removes the temporary file on quota failure', async () => {
  const root = installOpfs()
  const data = useAppStorage('developer-docs')
  await data.writeStream('docs', new Blob(['old']).stream())
  vi.spyOn(MemoryFile.prototype, 'createWritable').mockRejectedValueOnce(new DOMException('Full', 'QuotaExceededError'))
  await expect(data.writeStream('docs', new Blob(['new']).stream())).rejects.toMatchObject({ name: 'QuotaExceededError' })
  expect(await (await data.readBlob('docs'))?.text()).toBe('old')
  expect(await data.usage()).toBe(3)
  const namespace = await root.getDirectoryHandle('txunos-app-storage')
  const folder = [...namespace.children.values()][0] as MemoryDirectory
  expect(folder.children.size).toBe(1)
  await data.clear()
  expect(namespace.children.size).toBe(0)
  expect(await data.usage()).toBe(0)
})

it('evicts by bytes and last use, invalidates only the changed drive and rejects stale previews', async () => {
  installOpfs()
  const cache = thumbnailCache()
  const signal = new AbortController().signal
  const keys = ['a', 'b', 'c'].map(mountId => thumbnailKey({ ...entry, mountId }))
  const preview = { blob: new Blob(['1234']), width: 10, height: 10 }
  expect(await thumbnailLimit()).toBe(256 * 1024 * 1024)
  await cache.setLimit(10)
  const now = vi.spyOn(Date, 'now').mockReturnValue(1)
  await cache.save(keys[0]!, preview, signal)
  now.mockReturnValue(100)
  await cache.save(keys[1]!, preview, signal)
  now.mockReturnValue(40000)
  await cache.lookup(keys[0]!)
  await cache.save(keys[2]!, preview, signal)
  expect(await cache.bytes()).toBe(8)
  expect(await cache.lookup(keys[1]!)).toBeUndefined()
  expect(await cache.lookup(keys[0]!)).toMatchObject({ width: 10 })
  await cache.invalidate({ kind: 'delete', target: entry })
  expect(await cache.bytes()).toBe(4)
  expect(await cache.lookup(keys[0]!)).toBeUndefined()
  expect(await cache.lookup(keys[2]!)).toBeDefined()
  await cache.clear()
  await expect(cache.save(keys[1]!, preview, signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(await thumbnailCache().bytes()).toBe(0)
  expect(await thumbnailLimit()).toBe(10)
})

it('handles concurrent upgrade attempts on a fresh origin without creating legacy databases', async () => {
  const locks = new Map<string, Promise<unknown>>()
  vi.stubGlobal('navigator', { locks: {
    request(name: string, operation: () => Promise<unknown>) {
      const pending = (locks.get(name) ?? Promise.resolve()).then(operation)
      locks.set(name, pending)
      return pending
    }
  } })
  vi.stubGlobal('localStorage', { getItem: () => null })
  const removeItem = vi.fn()
  vi.stubGlobal('sessionStorage', { removeItem })
  const warn = vi.fn(async () => {})
  await Promise.all([retireLegacy('/', warn), retireLegacy('/', warn)])
  expect(warn).not.toHaveBeenCalled()
  expect(removeItem).toHaveBeenCalledTimes(1)
  expect((await indexedDB.databases()).map(d => d.name)).toEqual(['txunos-app-storage'])
})

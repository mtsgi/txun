import { MemoryDirectory, MemoryFile } from './memory-directory'
import { thumbnailCache, thumbnailLimit } from '../../layers/core/app/utils/thumbnail-cache'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { createPinia, setActivePinia } from 'pinia'
import { useAppStorage } from '../../layers/core/app/composables/useAppStorage'
import { thumbnailKey, useThumbnail } from '../../layers/core/app/composables/useThumbnail'
import { useDesktopStore } from '../../layers/core/app/stores/desktop'
import { useFileSystemStore } from '../../layers/core/app/stores/filesystem'
import { registerDesktop, resetApp, retireLegacy } from '../../layers/core/app/utils/app-reset'
import { decodeCost, decodeLimit, resize } from '../../layers/core/app/utils/thumbnail-image'
import { budget } from '../../layers/core/app/utils/media-budget'
import { matchesMetadata } from '../../layers/gallery/app/metadata'
import { references, relink, unavailable, readLibrary, updateLibrary, follow, layout, media, type Library } from '../../layers/gallery/app/catalog'

async function registerTestTab(desktop: ReturnType<typeof useDesktopStore>) {
  const markers = new Map<string, string>()
  let name = ''
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('localStorage', {
    length: 0,
    setItem: (k: string, v: string) => markers.set(k, v),
    getItem: (k: string) => markers.get(k),
    removeItem: (k: string) => markers.delete(k)
  })
  vi.stubGlobal('BroadcastChannel', class extends EventTarget {
    postMessage() {}
  })
  vi.stubGlobal('navigator', { locks: {
    request(key: string, run: () => Promise<unknown>) {
      if (key.startsWith('txun:desktop:')) name = key
      return run()
    },
    query: async () => ({ held: [{ name }] })
  } })
  await registerDesktop(desktop)
  return markers
}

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
  await registerTestTab(d)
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

it('fails closed and allows checkpoints only during guarded close, including failed cleanup', async () => {
  const d = useDesktopStore()
  const app = { id: 'test', name: 'Test', nameKey: 'test', icon: '', component: 'Test', defaultWidth: 400, defaultHeight: 400 }
  const id = d.openWindow(app)
  const markers = await registerTestTab(d)
  expect(await resetApp(d, '@system/thumbnails')).toBe(false)
  const old = useAppStorage(app.id)
  await old.saveState('k', 1)
  let late: typeof old | undefined
  d.registerCloseGuard(id, async () => {
    expect(() => d.openWindow(app)).toThrow()
    late = useAppStorage(app.id)
    await late.saveState('k', 2)
    await old.saveState('k', 3)
    expect(await late.loadState('k')).toBe(3)
    await expect(late.clear()).rejects.toMatchObject({ name: 'AbortError' })
    await useAppStorage('other').saveState('k', 4)
    return true
  })
  await expect(resetApp(d, app.id)).resolves.toBe(true)
  expect(markers.size).toBe(0)
  await expect(late!.saveState('k', 5)).rejects.toMatchObject({ name: 'AbortError' })
  await expect(old.saveState('k', 6)).rejects.toMatchObject({ name: 'AbortError' })
  expect(await useAppStorage('other').loadState('k')).toBe(4)
  expect(await useAppStorage(app.id).usage()).toBe(0)
  await useAppStorage(app.id).saveState('k', 9)
  Object.assign(navigator, { storage: { getDirectory: () => Promise.reject(new Error('disk failure')) } })
  await expect(resetApp(d, app.id)).rejects.toThrow('disk failure')
  expect(markers.size).toBe(0)
  expect(d.openWindow(app)).toBeTruthy()
  vi.stubGlobal('BroadcastChannel', undefined)
  expect(await resetApp(d, app.id)).toBe(false)
  vi.stubGlobal('navigator', {})
  expect(await resetApp(d, app.id)).toBe(false)
  expect(await useAppStorage(app.id).loadState('k')).toBe(9)
})

it('keeps classified FileRefs through eviction, permission loss, cross-drive moves and relinking', async () => {
  const item = media(entry)!
  const tags = { favorite: true, tags: ['mountain'], albums: ['Trip'] }
  await updateLibrary({ roots: [], labels: { }, albums: ['Trip'] }, (lib) => {
    lib.labels[item.key] = tags
  })
  const cache = useAppStorage('gallery', 'cache')
  await cache.saveState('media:' + item.key, item)
  await cache.clear()
  const lib = (await readLibrary(useAppStorage('gallery')))!
  const ref = references(lib).get(item.key)!
  expect(ref).toMatchObject({ path: entry.path, type: 'image', unavailable: true })
  expect(unavailable(ref, { code: 'PERMISSION_DENIED' })).toMatchObject({ missing: false, unavailable: true })
  expect(unavailable(ref, { code: 'NOT_FOUND' })).toMatchObject({ missing: true, unavailable: false })
  follow(lib, { kind: 'move', source: entry, target: { mountId: 'external', path: '/unregistered/b.jpg' } })
  const [key] = references(lib).keys()
  expect(key).toBe('["external","/unregistered/b.jpg"]')
  const dest = media({ ...entry, path: '/c.jpg' })!
  lib.labels[dest.key] = { tags: ['sun'] }
  relink(lib, key!, dest)
  expect(lib.labels[dest.key]).toMatchObject({ ...tags, tags: ['sun', 'mountain'] })
  expect(lib.labels[key!]).toBeUndefined()
  follow(lib, { kind: 'delete', target: dest })
  expect(references(lib).size).toBe(0)
})

it('limits estimated peak decode cost and does not recycle a cancelled fallback until it settles', async () => {
  const cost = decodeCost(1000000, 6000, 4000, true)
  expect(cost * 2).toBeGreaterThan(decodeLimit)
  expect(() => decodeCost(1, 10000, 5000, true)).toThrow()
  expect(() => decodeCost(32000000, 6000, 4000, true)).toThrow()
  expect(() => decodeCost(1, 2000, 1200, false)).toThrow()
  const run = budget(decodeLimit)
  const a = new AbortController()
  const close = vi.fn()
  let finish!: () => void
  const bitmap = vi.fn(() => new Promise((resolve) => {
    finish = () => resolve({ close })
  }))
  vi.stubGlobal('createImageBitmap', bitmap)
  const file = new File([], 'a.png')
  const first = run(decodeLimit, a.signal, () => resize(file, 1200, 600, a.signal))
  await vi.waitFor(() => expect(bitmap).toHaveBeenCalledWith(file, expect.objectContaining({ resizeWidth: 256, resizeHeight: 128 })))
  a.abort()
  const next = vi.fn(async () => 1)
  const second = run(cost, new AbortController().signal, next)
  await Promise.resolve()
  expect(next).not.toHaveBeenCalled()
  finish()
  await expect(first).rejects.toMatchObject({ name: 'AbortError' })
  expect(close).toHaveBeenCalledOnce()
  expect(await second).toBe(1)
})

it('distinguishes unparsed, failed and nonmatching candidates', () => {
  const item = media(entry)!
  expect(matchesMetadata(item, 500, false, NaN, NaN)).toBe('pending')
  expect(matchesMetadata({ ...item, dimensionsFailed: true }, 500, false, NaN, NaN)).toBe('failed')
  expect(matchesMetadata({ ...item, width: 10, height: 20 }, 500, false, NaN, NaN)).toBe('excluded')
  expect(matchesMetadata(item, 0, true, 20, 40)).toBe('pending')
  expect(matchesMetadata({ ...item, taken: 29 }, 0, true, 20, 40)).toBe('match')
})

import { mountSuspended } from '@nuxt/test-utils/runtime'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { afterEach, expect, it, vi } from 'vitest'
import { useDesktopStore, useAppStorage, useFileSystemStore } from '#imports'
import Gallery from '#layers/txunos-gallery/app/components/apps/Gallery.vue'
import { media, updateLibrary } from '#layers/txunos-gallery/app/catalog'
import { resetPrefix } from '#layers/txunos-core/app/utils/reset-gate'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('checks the cross-tab reset marker synchronously before creating a window', async () => {
  const desktop = useDesktopStore()
  const gallery = desktop.apps.find(a => a.id === 'gallery')!
  localStorage.setItem(resetPrefix + gallery.id, 'other-tab')
  try {
    expect(() => desktop.openWindow(gallery)).toThrow('reset')
    const other = desktop.openWindow(desktop.apps.find(a => a.id === 'calculator')!)
    expect(desktop.getWindowById(other)).toBeDefined()
    await desktop.closeWindow(other)
  } finally {
    localStorage.removeItem(resetPrefix + gallery.id)
  }
})

it('rebuilds an out-of-library favorite after cache clear and distinguishes disconnected, missing and restored files', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('IDBKeyRange', IDBKeyRange)
  const desktop = useDesktopStore()
  const fs = useFileSystemStore()
  const ref = media({ mountId: 'external', kind: 'file', name: 'test.jpg', path: '/outside/test.jpg', size: 100, lastModified: 1 })!
  await updateLibrary({ roots: [], albums: [], labels: {} }, (lib) => {
    lib.labels[ref.key] = { favorite: true, tags: ['preserve'] }
  })
  vi.spyOn(fs, 'restoreMounts').mockResolvedValue()
  const stat = vi.spyOn(fs, 'stat').mockRejectedValue({ code: 'PERMISSION_DENIED' })
  const windowId = desktop.openWindow(desktop.apps.find(a => a.id === 'gallery')!)
  const wrapper = await mountSuspended(Gallery, { props: { windowId } })
  try {
    const cache = () => useAppStorage('gallery', 'cache')
    const get = () => cache().loadState<typeof ref>('media:' + ref.key)
    await vi.waitFor(async () => expect(await get()).toMatchObject({ unavailable: true, missing: false }))
    expect(wrapper.get('.tile').text()).toContain('★')
    stat.mockRejectedValue({ code: 'NOT_FOUND' })
    await cache().clear()
    await vi.waitFor(async () => expect((await get())?.missing).toBe(true))
    expect(wrapper.get('.tile').text()).toContain('test.jpg')
    stat.mockResolvedValue(ref)
    await cache().clear()
    await vi.waitFor(async () => expect((await get())?.size).toBe(100))
    expect(wrapper.get('.tile').text()).toContain('★')
    expect((await useAppStorage('gallery').loadState('label:' + ref.key))).toMatchObject({ tags: ['preserve'] })
  } finally {
    wrapper.unmount()
    await desktop.closeWindow(windowId)
  }
})

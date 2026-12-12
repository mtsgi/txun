import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDesktopStore } from '../../layers/core/app/stores/desktop'
import type { AppMeta } from '../../layers/core/app/stores/desktop'
import { windowCloseCoordinator } from '../../layers/core/app/utils/window-close'

const meta: AppMeta = {
  id: 'test', name: 'Test', nameKey: 'test', icon: 'test', component: 'Test', defaultWidth: 400, defaultHeight: 400
}

describe('window close guard', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('closes an unguarded window synchronously', async () => {
    const store = useDesktopStore()
    const id = store.openWindow(meta)
    const closing = store.closeWindow(id)
    expect(store.getWindowById(id)).toBeUndefined()
    await expect(closing).resolves.toBe(true)
  })

  it('raises a minimized window on another desktop and coalesces duplicate closes', async () => {
    const store = useDesktopStore()
    store.addVirtualDesktop()
    const remote = store.virtualDesktops.at(-1)!.id
    const id = store.openWindow(meta, { virtualDesktopId: remote, isMinimized: true })
    const response = Promise.withResolvers<boolean>()
    const guard = vi.fn(() => response.promise)
    windowCloseCoordinator(store).guards.set(id, guard)
    const first = store.closeWindow(id)
    const second = store.closeWindow(id)
    await vi.waitFor(() => expect(guard).toHaveBeenCalledTimes(1))
    expect(store.activeVirtualDesktopId).toBe(remote)
    expect(store.getWindowById(id)?.isMinimized).toBe(false)
    response.resolve(false)
    await expect(Promise.all([first, second])).resolves.toEqual([false, false])
    expect(store.getWindowById(id)).toBeDefined()
  })

  it('defers staged commits and reevaluates overlapping requests after cancellation', async () => {
    const store = useDesktopStore()
    store.addVirtualDesktop()
    const remote = store.virtualDesktops.at(-1)!.id
    const left = store.openWindow(meta, { virtualDesktopId: remote })
    const right = store.openWindow(meta, { virtualDesktopId: remote })
    const response = Promise.withResolvers<boolean>()
    const commit = vi.fn(() => true)
    const guards = windowCloseCoordinator(store).guards
    guards.set(left, () => ({ commit }))
    guards.set(right, () => response.promise)
    const batch = store.removeVirtualDesktop(remote)
    const single = store.closeWindow(left)
    response.resolve(false)
    await expect(batch).resolves.toBe(false)
    await expect(single).resolves.toBe(true)
    expect(commit).toHaveBeenCalledTimes(1)
    expect(store.getWindowById(right)).toBeDefined()
  })
})

import { mountSuspended } from '@nuxt/test-utils/runtime'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { expect, it, vi } from 'vitest'
import EditorWorkspace from '#layers/txunos-text-editor/app/components/editor/EditorWorkspace.vue'
import type { EditorSession } from '#layers/txunos-text-editor/app/editor/session'
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'
import { useFileSystemStore } from '#layers/txunos-core/app/stores/filesystem'

it('checkpoints scroll-only changes independently, including positions captured at pagehide', async () => {
  const storage = new IDBFactory()
  vi.stubGlobal('indexedDB', storage)
  const write = vi.spyOn(IDBObjectStore.prototype, 'put')
  const snapshots = () => write.mock.calls
    .map(args => (args[0] as { value: EditorSession }).value)
    .filter(record => record.schema === 1)
  const filesystem = useFileSystemStore()
  vi.spyOn(filesystem, 'restoreMounts').mockResolvedValue()
  vi.spyOn(filesystem, 'readFileBlob').mockResolvedValue(new File(['line\n'.repeat(240)], 'scroll.txt'))
  const desktop = useDesktopStore()
  const app = desktop.apps.find(app => app.id === 'text-editor')!
  const args = { mountId: 'local', path: '/scroll.txt' }
  const left = desktop.openWindow(app, { args })
  const right = desktop.openWindow(app, { args })
  const first = await mountSuspended(EditorWorkspace, { props: { windowId: left } })
  const second = await mountSuspended(EditorWorkspace, { props: { windowId: right } })
  try {
    await vi.waitFor(() => expect(snapshots().at(-1)?.windows).toHaveLength(2), { timeout: 2500 })
    const baseline = snapshots().length
    const firstScroll = first.get('.cm-scroller').element as HTMLElement
    const secondScroll = second.get('.cm-scroller').element as HTMLElement
    firstScroll.scrollTop = 310
    firstScroll.scrollLeft = 90
    firstScroll.dispatchEvent(new Event('scroll'))
    firstScroll.scrollTop += 10
    firstScroll.dispatchEvent(new Event('scroll'))
    expect(snapshots()).toHaveLength(baseline)
    await vi.waitFor(() => {
      const snapshot = snapshots().at(-1)
      expect(snapshot?.windows[0]?.tabs[0]?.view).toMatchObject({ top: 320, left: 90 })
      expect(snapshot?.windows[1]?.tabs[0]?.view).toMatchObject({ top: 0, left: 0 })
      expect(snapshot?.documents[0]?.draft).toBeUndefined()
    }, { timeout: 2500 })
    expect(snapshots()).toHaveLength(baseline + 1)

    // Capture directly from the active editor when the browser hasn't fired scroll yet.
    secondScroll.scrollTop = 750
    secondScroll.scrollLeft = 45
    window.dispatchEvent(new Event('pagehide'))
    await vi.waitFor(() => {
      const snapshot = snapshots().at(-1)
      expect(snapshot?.windows[0]?.tabs[0]?.view).toMatchObject({ top: 320, left: 90 })
      expect(snapshot?.windows[1]?.tabs[0]?.view).toMatchObject({ top: 750, left: 45 })
    })
  } finally {
    first.unmount()
    second.unmount()
    await desktop.closeWindows([left, right])
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

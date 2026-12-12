import { storageArea } from '#layers/txunos-core/app/composables/useAppStorage'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { defineComponent, h } from 'vue'
import { expect, it, vi } from 'vitest'
import { useAppStorage, useDesktopStore, useFileSystemStore } from '#imports'
import { registerDesktop, resetApp } from '#layers/txunos-core/app/utils/app-reset'
import { useEditorWorkspace } from '#layers/txunos-text-editor/app/editor/workspace'

it('persists real editor close checkpoints before fencing writes and clearing the session', async () => {
  const desktop = useDesktopStore()
  const editor = desktop.apps.find(a => a.id === 'text-editor')!
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('IDBKeyRange', IDBKeyRange)
  vi.stubGlobal('BroadcastChannel', class extends EventTarget {
    postMessage() {}
  })
  let lease = ''
  const locks = {
    request(name: string, run: () => Promise<unknown>) {
      if (name.startsWith('txun:desktop:')) lease = name
      return run()
    },
    query: async () => ({ held: [{ name: lease }] })
  }
  const original = Object.getOwnPropertyDescriptor(navigator, 'locks')
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })
  await registerDesktop(desktop)
  const fs = useFileSystemStore()
  const file = { mountId: 'txunos-default', path: '/keep.txt' }
  let saved = ''
  vi.spyOn(fs, 'writeFile').mockImplementation(async (_, blob) => {
    saved = await (blob as Blob).text()
  }).mockRejectedValueOnce(new Error('disk full'))
  vi.spyOn(fs, 'readFileBlob').mockImplementation(async () => new File([saved], 'keep.txt'))
  const choose = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce('save').mockResolvedValueOnce('save').mockResolvedValueOnce('discard')
  const dialog = { choose, alert: vi.fn(), confirm: vi.fn(), prompt: vi.fn() }
  const picker = { openFile: vi.fn(), openFiles: vi.fn(), openDirectory: vi.fn(), saveFile: vi.fn().mockResolvedValue({ file, overwrite: false }) }
  const open = async (draft = '') => {
    const id = desktop.openWindow(editor, {}, true)
    return mountSuspended(defineComponent({
      setup() {
        const workspace = useEditorWorkspace()
        const win = workspace.register(id, dialog, picker)
        workspace.blank(win, draft, 'keep.txt', !!draft)
        desktop.registerCloseGuard(id, workspace.closeWindow)
        return () => h('div')
      }
    }))
  }
  const hosts = []
  try {
    const reset = () => resetApp(desktop, editor.id)
    const area = () => useAppStorage(editor.id)
    const untouched = [useAppStorage('gallery'), storageArea('@system/thumbnails', 'cache'), storageArea('@system/upgrade', 'data')]
    for (const other of untouched) await other.saveState('sentinel', 42)
    const locale = desktop.locale
    const stale = area()
    await stale.saveState('sentinel', 1)
    hosts.push(await open())
    expect(await reset()).toBe(true)
    expect(await area().usage()).toBe(0)
    await expect(stale.saveState('late', true)).rejects.toMatchObject({ name: 'AbortError' })
    hosts.push(await open('retain me'), await open())
    await vi.waitFor(async () => expect(await area().entries('session:')).toHaveLength(1), { timeout: 3000 })
    for (const reason of ['cancel', 'save failure']) {
      expect(await reset(), reason).toBe(false)
      expect(desktop.windows.filter(w => w.appId === editor.id)).toHaveLength(2)
      expect(await area().entries('session:')).toHaveLength(1)
    }
    expect(await reset()).toBe(true)
    expect(saved).toBe('retain me')
    expect(await area().usage()).toBe(0)
    hosts.push(await open('discard me'))
    expect(await reset()).toBe(true)
    expect(saved).toBe('retain me')
    expect(await area().usage()).toBe(0)
    for (const other of untouched) expect(await other.loadState('sentinel')).toBe(42)
    expect(desktop.locale).toBe(locale)
  } finally {
    for (const host of hosts) host.unmount()
    if (original) Object.defineProperty(navigator, 'locks', original)
    else Reflect.deleteProperty(navigator, 'locks')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

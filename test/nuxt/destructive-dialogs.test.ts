import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import type { VNode } from 'vue'
import { UApp } from '#components'
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'
import { useWindowDialogStore } from '#layers/txunos-core/app/stores/window-dialog'
import { useClipboardStore } from '#layers/txunos-core/app/stores/clipboard'
import { useFileDialogStore } from '#layers/txunos-core/app/stores/file-dialog'
import DesktopFileDialog from '#layers/txunos-core/app/components/desktop/DesktopFileDialog.vue'
import { DEFAULT_MOUNT_ID, useFileSystemStore } from '#layers/txunos-core/app/stores/filesystem'
import TextEditor from '#layers/txunos-text-editor/app/components/apps/TextEditor.vue'
import WhiteboardApp from '#layers/txunos-whiteboard/app/components/apps/WhiteboardApp.vue'
import ClipboardApp from '#layers/txunos-clipboard/app/components/apps/ClipboardApp.vue'
import DesktopClipboardHistory from '#layers/txunos-core/app/components/desktop/DesktopClipboardHistory.vue'

const { loadState } = vi.hoisted(() => ({ loadState: vi.fn() }))
mockNuxtImport('useDesktopStorage', () => () => ({ loadState, saveState: vi.fn() }))

function openApp(appId: string): string {
  const desktop = useDesktopStore()
  return desktop.openWindow(desktop.apps.find(app => app.id === appId)!)
}

function mountWithTooltips(render: () => VNode) {
  return mountSuspended(defineComponent({
    setup: () => () => h(UApp, null, { default: render })
  }))
}

afterEach(() => {
  vi.restoreAllMocks()
  loadState.mockReset()
})

describe('App operations awaiting a destructive confirmation', () => {
  it('keeps the selected editor tab and closes the original target even if it moves or has already closed', async () => {
    vi.spyOn(useFileSystemStore(), 'restoreMounts').mockResolvedValue()
    const dialogs = useWindowDialogStore()
    const windowId = openApp('text-editor')
    const editor = await mountSuspended(TextEditor, { props: { windowId } })
    try {
      const tab = (index: number) => editor.findAll('.tab-item')[index]!
      const field = () => editor.get('textarea')
      const close = (index: number) => tab(index).get('.tab-close-btn').trigger('click')
      const create = () => editor.get('.toolbar button:has(.i-lucide\\:file-plus)').trigger('click')

      await create()
      await field().setValue('discard only this draft')
      await create()
      await field().setValue('keep this draft')
      await tab(1).trigger('click')
      await close(1)
      expect(dialogs.active?.options).toMatchObject({ windowId, destructive: true })
      dialogs.cancel(dialogs.active!.id)
      await flushPromises()
      expect(editor.findAll('.tab-item')).toHaveLength(3)
      expect((field().element as HTMLTextAreaElement).value).toBe('discard only this draft')

      await close(1)
      await close(1)
      await close(0)
      await tab(1).trigger('click')
      dialogs.submit(dialogs.active!.id)
      await flushPromises()
      dialogs.submit(dialogs.active!.id)
      await flushPromises()
      expect(editor.findAll('.tab-item')).toHaveLength(1)
      expect((field().element as HTMLTextAreaElement).value).toBe('keep this draft')
    } finally {
      useDesktopStore().closeWindow(windowId)
      editor.unmount()
    }
  })

  it('clears and deletes the original whiteboard while keeping a different selected board and its strokes', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    loadState.mockResolvedValue({
      activeBoardId: 'a',
      boards: ['a', 'b'].map(id => ({
        id, name: id.toUpperCase(), background: 'grid', createdAt: 1, updatedAt: 1,
        strokes: [{ id: `stroke-${id}`, tool: 'pen', color: '#000', width: 3, points: [{ x: 0, y: 0 }] }]
      }))
    })
    const dialogs = useWindowDialogStore()
    const windowId = openApp('whiteboard')
    const board = await mountSuspended(WhiteboardApp, { props: { windowId } })
    try {
      const card = (index: number) => board.findAll('.board-card')[index]!
      const clear = () => board.get('.sidebar-actions button:has(.i-lucide\\:eraser)').trigger('click')
      const remove = () => board.get('.sidebar-actions button:has(.i-lucide\\:trash-2)').trigger('click')

      await clear()
      expect(dialogs.active?.options).toMatchObject({ windowId, destructive: true })
      dialogs.cancel(dialogs.active!.id)
      await flushPromises()
      expect(card(0).get('.board-card-meta').text()).toMatch(/^1 /)
      expect(card(0).classes()).toContain('active')

      await clear()
      await card(1).trigger('click')
      dialogs.submit(dialogs.active!.id)
      await flushPromises()
      expect(card(0).get('.board-card-meta').text()).toMatch(/^0 /)
      expect(card(1).get('.board-card-meta').text()).toMatch(/^1 /)
      expect(card(1).classes()).toContain('active')

      await card(0).trigger('click')
      await remove()
      dialogs.cancel(dialogs.active!.id)
      await flushPromises()
      expect(board.findAll('.board-card')).toHaveLength(2)
      await remove()
      await clear()
      await card(1).trigger('click')
      dialogs.submit(dialogs.active!.id)
      await flushPromises()
      dialogs.submit(dialogs.active!.id)
      await flushPromises()
      expect(board.findAll('.board-card')).toHaveLength(1)
      expect(card(0).get('.board-card-name').text()).toBe('B')
      expect(card(0).get('.board-card-meta').text()).toMatch(/^1 /)
      expect(card(0).classes()).toContain('active')
    } finally {
      useDesktopStore().closeWindow(windowId)
      board.unmount()
    }
  })

  it('clears the captured clipboard items after confirmation and cancels pending app requests on owner close', async () => {
    const store = useClipboardStore()
    store.clearHistory(false)
    const prior = store.addEntry({ type: 'text', content: 'Prior', pinned: false, textPreview: 'Prior' })
    const pinned = store.addEntry({ type: 'text', content: 'Pinned', pinned: true, textPreview: 'Pinned' })
    const dialogs = useWindowDialogStore()
    const windowId = openApp('clipboard')
    const clipboard = await mountWithTooltips(() => h(ClipboardApp, { windowId }))
    try {
      const button = clipboard.get('.toolbar-right-actions button:has(.i-lucide\\:trash-2)')
      await button.trigger('click')
      expect(dialogs.active?.options).toMatchObject({ windowId, destructive: true })
      dialogs.cancel(dialogs.active!.id)
      await flushPromises()
      expect(store.history.map(entry => entry.id)).toEqual([pinned.id, prior.id])

      await button.trigger('click')
      const recent = store.addEntry({ type: 'text', content: 'New', pinned: false, textPreview: 'New' })
      dialogs.submit(dialogs.active!.id)
      await flushPromises()
      expect(store.history.map(entry => entry.id)).toEqual([recent.id, pinned.id])

      await button.trigger('click')
      useDesktopStore().closeWindow(windowId)
      await flushPromises()
      expect(dialogs.active).toBeUndefined()
      expect(store.history.map(entry => entry.id)).toEqual([recent.id, pinned.id])
    } finally {
      useDesktopStore().closeWindow(windowId)
      store.clearHistory(false)
      clipboard.unmount()
    }
  })

  it('uses a desktop-wide confirmation for the quick clipboard and leaves its Escape key to the dialog', async () => {
    const store = useClipboardStore()
    const dialogs = useWindowDialogStore()
    store.clearHistory(false)
    const item = store.addEntry({ type: 'text', content: 'Quick', pinned: false, textPreview: 'Quick' })
    vi.spyOn(store, 'syncFromNativeClipboard').mockResolvedValue(null)
    const history = await mountWithTooltips(() => h(DesktopClipboardHistory))
    try {
      store.openQuickHistory()
      await flushPromises()
      const button = new DOMWrapper(document.body).get('.header-actions button:has(.i-lucide\\:trash-2)')
      await button.trigger('click')
      expect(dialogs.active?.options.windowId).toBeUndefined()
      expect(dialogs.active?.options).toMatchObject({ destructive: true })
      const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })
      window.dispatchEvent(escape)
      expect(escape.defaultPrevented).toBe(false)
      expect(store.isQuickHistoryOpen).toBe(true)
      dialogs.cancel(dialogs.active!.id)
      await flushPromises()
      expect(store.history.map(entry => entry.id)).toEqual([item.id])

      await button.trigger('click')
      dialogs.submit(dialogs.active!.id)
      await flushPromises()
      expect(store.history).toHaveLength(0)
    } finally {
      if (dialogs.active) dialogs.cancel(dialogs.active.id)
      store.closeQuickHistory()
      store.clearHistory(false)
      history.unmount()
    }
  })

  it('keeps the file chooser open on overwrite cancel and ignores approval from an obsolete save request', async () => {
    const fs = useFileSystemStore()
    const previous = fs.mounts
    fs.mounts = [{
      id: DEFAULT_MOUNT_ID, name: 'TxunOS', kind: 'internal', available: true, permission: 'granted',
      updatedAt: 0, createdAt: 0
    }]
    vi.spyOn(fs, 'restoreMounts').mockResolvedValue()
    vi.spyOn(fs, 'listDirectory').mockResolvedValue([])
    vi.spyOn(fs, 'exists').mockResolvedValue(true)
    const files = useFileDialogStore()
    const dialogs = useWindowDialogStore()
    const chooser = await mountSuspended(DesktopFileDialog)
    try {
      const oldRequest = files.open({ mode: 'save-file' })
      await flushPromises()
      files.fileNameInput = 'existing.txt'
      await flushPromises()
      const button = new DOMWrapper(document.body).get('.dialog-footer-right button:last-child')
      await button.trigger('click')
      await flushPromises()
      expect(dialogs.active?.options).toMatchObject({ destructive: true })
      dialogs.cancel(dialogs.active!.id)
      await flushPromises()
      expect(files.isOpen).toBe(true)

      await button.trigger('click')
      await flushPromises()
      const replacement = files.open({ mode: 'save-file' })
      files.fileNameInput = 'existing.txt'
      dialogs.submit(dialogs.active!.id)
      await flushPromises()
      await expect(oldRequest).resolves.toBeNull()
      expect(files.isOpen).toBe(true)
      files.cancel()
      await expect(replacement).resolves.toBeNull()
    } finally {
      files.cancel()
      if (dialogs.active) dialogs.cancel(dialogs.active.id)
      fs.mounts = previous
      chooser.unmount()
    }
  })
})

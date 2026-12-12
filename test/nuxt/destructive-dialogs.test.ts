import { EditorView } from '@codemirror/view'
import { IDBFactory } from 'fake-indexeddb'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import type { VNode } from 'vue'
import { UApp } from '#components'
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'
import { useWindowDialogStore } from '#layers/txunos-core/app/stores/window-dialog'
import { useClipboardStore } from '#layers/txunos-core/app/stores/clipboard'
import { useFileSystemStore } from '#layers/txunos-core/app/stores/filesystem'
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
  it('keeps all drafts when a window close is cancelled after choosing to discard one tab', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory())
    loadState.mockResolvedValue(undefined)
    vi.spyOn(useFileSystemStore(), 'restoreMounts').mockResolvedValue()
    const dialogs = useWindowDialogStore()
    const windowId = openApp('text-editor')
    const desktop = useDesktopStore()
    const editor = await mountSuspended(TextEditor, { props: { windowId } })
    try {
      const fill = async (text: string) => {
        await vi.waitFor(() => expect(editor.find('.cm-editor').exists()).toBe(true))
        const view = EditorView.findFromDOM(editor.get('.cm-editor').element as HTMLElement)!
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
      }
      await fill('first draft')
      await editor.get('button[aria-label="New Document"]').trigger('click')
      await fill('second draft')
      const closing = desktop.closeWindow(windowId)
      await vi.waitFor(() => expect(dialogs.activeFor(windowId)?.kind).toBe('choice'))
      dialogs.submit(dialogs.activeFor(windowId)!.id, 'discard')
      await vi.waitFor(() => expect(dialogs.activeFor(windowId)?.kind).toBe('choice'))
      dialogs.cancel(dialogs.activeFor(windowId)!.id)
      await expect(closing).resolves.toBe(false)
      expect(editor.findAll('[role=tab]')).toHaveLength(2)
      expect(editor.get('.cm-content').text()).toBe('second draft')
    } finally {
      editor.unmount()
      await desktop.closeWindow(windowId)
      vi.unstubAllGlobals()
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
      expect(dialogs.activeFor(windowId)).toMatchObject({ options: { windowId, destructive: true } })
      dialogs.cancel(dialogs.activeFor(windowId)!.id)
      await flushPromises()
      expect(card(0).get('.board-card-meta').text()).toMatch(/^1 /)
      expect(card(0).classes()).toContain('active')

      await clear()
      await card(1).trigger('click')
      dialogs.submit(dialogs.activeFor(windowId)!.id)
      await flushPromises()
      expect(card(0).get('.board-card-meta').text()).toMatch(/^0 /)
      expect(card(1).get('.board-card-meta').text()).toMatch(/^1 /)
      expect(card(1).classes()).toContain('active')

      await card(0).trigger('click')
      await remove()
      dialogs.cancel(dialogs.activeFor(windowId)!.id)
      await flushPromises()
      expect(board.findAll('.board-card')).toHaveLength(2)
      await remove()
      await clear()
      await card(1).trigger('click')
      dialogs.submit(dialogs.activeFor(windowId)!.id)
      await flushPromises()
      dialogs.submit(dialogs.activeFor(windowId)!.id)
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
      expect(dialogs.activeFor(windowId)).toMatchObject({ options: { windowId, destructive: true } })
      dialogs.cancel(dialogs.activeFor(windowId)!.id)
      await flushPromises()
      expect(store.history.map(entry => entry.id)).toEqual([pinned.id, prior.id])

      await button.trigger('click')
      const recent = store.addEntry({ type: 'text', content: 'New', pinned: false, textPreview: 'New' })
      dialogs.submit(dialogs.activeFor(windowId)!.id)
      await flushPromises()
      expect(store.history.map(entry => entry.id)).toEqual([recent.id, pinned.id])

      await button.trigger('click')
      useDesktopStore().closeWindow(windowId)
      await flushPromises()
      expect(dialogs.activeFor(windowId)).toBeUndefined()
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
})

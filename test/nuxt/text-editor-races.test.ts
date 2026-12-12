import { EditorSelection } from '@codemirror/state'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { IDBFactory } from 'fake-indexeddb'
import { defineComponent, h } from 'vue'
import { expect, it, vi } from 'vitest'
import { useEditorWorkspace } from '#layers/txunos-text-editor/app/editor/workspace'
import { newViewState } from '#layers/txunos-text-editor/app/editor/document'
import { parseText } from '#layers/txunos-text-editor/app/editor/encoding'
import { createSessionStorage } from '#layers/txunos-text-editor/app/editor/session'
import type { EditorSession } from '#layers/txunos-text-editor/app/editor/session'
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'
import { useFileSystemStore } from '#layers/txunos-core/app/stores/filesystem'
import type { FileSaveResult } from '#layers/txunos-core/app/composables/useFileDialog'
import type { FileRef } from '#layers/txunos-core/app/utils/filesystem-types'
import { getFileVersion } from '#layers/txunos-core/app/utils/filesystem-version'

it('coordinates Save As, file opens, and recovery without duplicating a live document', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  const disk = new Map([
    ['/source.txt', 'source on disk'],
    ['/saved.txt', 'old destination'],
    ['/failed.txt', 'destination before failure'],
    ['/cancelled.txt', 'destination after cancellation']
  ])
  const ref = (path: string): FileRef => ({ mountId: 'on-device', path })
  const filesystem = useFileSystemStore()
  vi.spyOn(filesystem, 'restoreMounts').mockResolvedValue()
  const reads = vi.spyOn(filesystem, 'readFileBlob').mockImplementation(async ({ path }) => {
    const text = disk.get(path)
    if (text === undefined) throw new DOMException('Missing', 'NotFoundError')
    return new File([text], path, { lastModified: 21 })
  })
  const writes = vi.spyOn(filesystem, 'writeFile').mockImplementation(async ({ path }, contents) => {
    disk.set(path, await (contents as Blob).text())
  })
  const desktop = useDesktopStore()
  const app = desktop.apps.find(app => app.id === 'text-editor')!
  let workspace!: ReturnType<typeof useEditorWorkspace>
  const host = await mountSuspended(defineComponent({
    setup() {
      workspace = useEditorWorkspace()
      return () => h('div')
    }
  }))
  const dialog = {
    alert: vi.fn().mockResolvedValue(undefined),
    confirm: vi.fn().mockResolvedValue(false),
    prompt: vi.fn().mockResolvedValue(null),
    choose: vi.fn().mockResolvedValue(null)
  }
  const fileDialog = {
    openFile: vi.fn().mockResolvedValue(null),
    openFiles: vi.fn().mockResolvedValue(null),
    openDirectory: vi.fn().mockResolvedValue(null),
    saveFile: vi.fn<() => Promise<FileSaveResult | null>>()
  }
  const windows: ReturnType<typeof workspace.register>[] = []
  function openWindow() {
    const window = workspace.register(desktop.openWindow(app), dialog, fileDialog)
    windows.push(window)
    return window
  }
  async function pick(file: FileRef) {
    fileDialog.saveFile.mockResolvedValueOnce({
      file, overwrite: true, format: null, expectedVersion: await getFileVersion(await reads(file))
    })
  }
  async function session(file: FileRef) {
    const storage = createSessionStorage()
    const source: EditorSession = {
      id: storage.id, schema: 1, updated: Date.now(),
      documents: [
        { id: 'clean', name: 'saved.txt', file },
        { id: 'draft', name: 'saved.txt', file, draft: { ...parseText('recovery draft'), encoding: 'utf8', bom: false } }
      ],
      windows: [{ active: 0, tabs: ['clean', 'draft'].map(documentId => ({ documentId, view: newViewState(), preferences: {} })) }]
    }
    await storage.write(source)
    storage.release()
    return source
  }
  const writeStarted = Promise.withResolvers<undefined>()
  const letSaveFinish = Promise.withResolvers<undefined>()
  const failedWriteStarted = Promise.withResolvers<undefined>()
  const letFailureFinish = Promise.withResolvers<undefined>()
  const picker = Promise.withResolvers<FileSaveResult | null>()
  try {
    const writer = openWindow()
    const originalView = openWindow()
    const reader = openWindow()
    const recovery = openWindow()
    const original = ref('/source.txt')
    const destination = ref('/saved.txt')
    await workspace.open(writer, original)
    await workspace.open(originalView, original)
    const originalTab = writer.tabs[0]!
    const originalDocument = originalTab.document
    originalDocument.edit(originalTab.id, {
      changes: { from: 0, to: originalDocument.state.doc.length, insert: 'contents of the Save As snapshot' }
    }, EditorSelection.single(0))

    const backup = await session(ref('/past/../saved.txt'))
    await pick(destination)
    writes.mockImplementationOnce(async ({ path }, contents) => {
      writeStarted.resolve(undefined)
      await letSaveFinish.promise
      disk.set(path, await (contents as Blob).text())
    })
    const save = workspace.save(writer, originalTab, 'as')
    await writeStarted.promise
    reads.mockClear()
    const opening = workspace.open(reader, ref('/alias/../saved.txt'))
    const restoring = workspace.restore(recovery, backup)
    await flushPromises()
    expect(reads).not.toHaveBeenCalled()
    expect(reader.tabs).toHaveLength(0)
    expect(recovery.tabs).toHaveLength(0)

    letSaveFinish.resolve(undefined)
    await expect(save).resolves.toBe(true)
    await opening
    await expect(restoring).resolves.toBe(true)
    const savedDocument = originalTab.document
    expect(reader.tabs[0]?.document).toBe(savedDocument)
    expect(recovery.tabs[0]?.document).toBe(savedDocument)
    expect(savedDocument.file).toEqual(destination)
    expect(savedDocument.dirty).toBe(false)
    expect(savedDocument.state.doc.toString()).toBe('contents of the Save As snapshot')
    expect(recovery.tabs[1]?.document.file).toBeUndefined()
    expect(recovery.tabs[1]?.document.state.doc.toString()).toBe('recovery draft')
    expect(originalView.tabs[0]?.document).toBe(originalDocument)
    expect(originalDocument.dirty).toBe(true)
    expect(reader.tabs[0]?.document.history(reader.tabs[0].id, 'undo')).toBe(true)
    expect(savedDocument.state.doc.toString()).toBe('source on disk')
    expect(recovery.tabs[0]?.document.dirty).toBe(true)

    const failed = ref('/failed.txt')
    await pick(failed)
    writes.mockImplementationOnce(async () => {
      failedWriteStarted.resolve(undefined)
      await letFailureFinish.promise
      throw new DOMException('denied', 'NotAllowedError')
    })
    const failure = workspace.save(writer, originalTab, 'as')
    await failedWriteStarted.promise
    const afterFailure = workspace.open(reader, failed)
    await flushPromises()
    expect(reader.tabs).toHaveLength(1)
    letFailureFinish.resolve(undefined)
    await expect(failure).resolves.toBe(false)
    await afterFailure
    expect(reader.tabs[1]?.document.state.doc.toString()).toBe('destination before failure')
    expect(originalTab.document).toBe(savedDocument)
    expect(savedDocument.saving).toBe(false)

    fileDialog.saveFile.mockReturnValueOnce(picker.promise)
    const cancelled = workspace.save(writer, originalTab, 'as')
    const afterCancellation = workspace.open(reader, ref('/cancelled.txt'))
    picker.resolve(null)
    await expect(cancelled).resolves.toBe(false)
    await afterCancellation
    expect(reader.tabs[2]?.document.state.doc.toString()).toBe('destination after cancellation')
    expect(originalTab.document).toBe(savedDocument)
    expect(writes).toHaveBeenCalledTimes(2)
  } finally {
    letSaveFinish.resolve(undefined)
    letFailureFinish.resolve(undefined)
    picker.resolve(null)
    for (const window of windows) {
      workspace.unregister(window)
      await desktop.closeWindow(window.id)
    }
    host.unmount()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

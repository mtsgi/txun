import { EditorSelection } from '@codemirror/state'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { IDBFactory } from 'fake-indexeddb'
import { defineComponent, h } from 'vue'
import { expect, it, vi } from 'vitest'
import { useEditorWorkspace } from '#layers/txunos-text-editor/app/editor/workspace'
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'
import { useFileSystemStore } from '#layers/txunos-core/app/stores/filesystem'
import type { FileDialogApi } from '#layers/txunos-core/app/composables/useFileDialog'
import type { WindowDialogApi } from '#layers/txunos-core/app/composables/useWindowDialog'
import { getFileVersion, sameFileVersion } from '#layers/txunos-core/app/utils/filesystem-version'
import { DesktopFileSystemError } from '#layers/txunos-core/app/utils/filesystem-types'

it('shares saves and edits by FileRef and keeps revisions newer than an in-flight save', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  const fs = useFileSystemStore()
  vi.spyOn(fs, 'restoreMounts').mockResolvedValue()
  const first = { mountId: 'on-device', path: '/notes.txt' }
  const external = { mountId: 'external', path: '/notes.txt' }
  let disk = 'initial'
  const reads = vi.spyOn(fs, 'readFileBlob').mockImplementation(async file =>
    new File([file.mountId === external.mountId ? 'external' : disk], 'notes.txt', { lastModified: 21 }))
  const socket = Promise.withResolvers<undefined>()
  const started = Promise.withResolvers<undefined>()
  let delay = true
  vi.spyOn(fs, 'writeFile').mockImplementation(async (file, content, options) => {
    const current = await getFileVersion(await reads(file))
    if (!options?.expectedVersion || !sameFileVersion(options.expectedVersion, current)) {
      throw new DesktopFileSystemError('FILE_CHANGED', 'changed')
    }
    started.resolve(undefined)
    if (delay) await socket.promise
    disk = await (content as Blob).text()
  })
  const desktop = useDesktopStore()
  const app = desktop.apps.find(item => item.id === 'text-editor')!
  const ids = [desktop.openWindow(app), desktop.openWindow(app)]
  let workspace!: ReturnType<typeof useEditorWorkspace>
  const host = await mountSuspended(defineComponent({
    setup() {
      workspace = useEditorWorkspace()
      return () => h('div')
    }
  }))
  const dialog: WindowDialogApi = {
    alert: vi.fn().mockResolvedValue(undefined),
    confirm: vi.fn().mockResolvedValue(false),
    prompt: vi.fn().mockResolvedValue(null),
    choose: vi.fn().mockResolvedValue(null)
  }
  const fileDialog: FileDialogApi = {
    openFile: vi.fn().mockResolvedValue(null),
    openFiles: vi.fn().mockResolvedValue(null),
    openDirectory: vi.fn().mockResolvedValue(null),
    saveFile: vi.fn().mockResolvedValue(null)
  }
  const [left, right] = ids.map(id => workspace.register(id, dialog, fileDialog)) as [
    ReturnType<typeof workspace.register>, ReturnType<typeof workspace.register>
  ]
  try {
    await workspace.open(left, first)
    await workspace.open(right, first)
    await workspace.open(right, external)
    const tab = left.tabs[0]!
    const document = tab.document
    expect(right.tabs[0]?.document).toBe(document)
    expect(right.tabs[1]?.document).not.toBe(document)
    const selection = EditorSelection.single(0)
    document.edit(tab.id, { changes: { from: 0, to: 7, insert: 'the captured version' } }, selection)
    const save = workspace.save(left, tab)
    await started.promise
    document.edit(right.tabs[0]!.id, { changes: { from: 20, insert: ' and later edits' } }, selection)
    socket.resolve(undefined)
    await expect(save).resolves.toBe(true)
    expect(disk).toBe('the captured version')
    expect(document.dirty).toBe(true)
    delay = false
    disk = 'outside'
    await expect(workspace.save(left, tab)).resolves.toBe(false)
    expect(document.state.doc.toString()).toBe('the captured version and later edits')
    expect(document.conflict?.kind).toBe('changed')
    await expect(workspace.save(left, tab, 'as')).resolves.toBe(false)
    expect(document.dirty).toBe(true)
  } finally {
    socket.resolve(undefined)
    workspace.unregister(left)
    workspace.unregister(right)
    host.unmount()
    for (const id of ids) await desktop.closeWindow(id)
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

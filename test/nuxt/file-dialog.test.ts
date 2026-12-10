import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useFileDialog } from '#imports'
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'
import { useClipboardStore } from '#layers/txunos-core/app/stores/clipboard'
import { useWindowDialogStore } from '#layers/txunos-core/app/stores/window-dialog'
import { DEFAULT_MOUNT_ID, useFileSystemStore } from '#layers/txunos-core/app/stores/filesystem'
import type { FileSystemChange, FileSystemEntry } from '#layers/txunos-core/app/stores/filesystem'
import { DesktopFileSystemError } from '#layers/txunos-core/app/utils/filesystem-types'
import WindowDialogHost from '#layers/txunos-core/app/components/desktop/WindowDialogHost.vue'
import FileManager from '#layers/txunos-file-manager/app/components/apps/FileManager.vue'

const internal = DEFAULT_MOUNT_ID
const external = 'external-drive'
const textFormat = { id: 'text', label: 'Text', extensions: ['txt'], mimeTypes: ['text/*'], defaultExtension: 'txt' }

function entry(mountId: string, path: string, kind: FileSystemEntry['kind'] = 'file'): FileSystemEntry {
  return { mountId, path, kind, name: path.split('/').at(-1)!, mime: kind === 'file' ? 'text/plain' : undefined }
}

describe('window scoped file dialogs', () => {
  let desktop: ReturnType<typeof useDesktopStore>
  let fs: ReturnType<typeof useFileSystemStore>
  let dialogs: ReturnType<typeof useWindowDialogStore>
  let windowId: string
  let directory: FileSystemEntry[]
  let originalMounts: typeof fs.mounts
  let originallyRestored: boolean
  let listeners: Set<(change: FileSystemChange) => void>
  let forbidden: Set<string>
  let host: VueWrapper

  function emit(change: FileSystemChange): void {
    for (const listener of listeners) listener(change)
  }

  function clickEntry(name: string, action = 'click') {
    return host.findAll('.grid-item').find(item => item.text().trim() === name)!.trigger(action)
  }

  function submitFile() {
    return host.get('form.file-dialog').trigger('submit')
  }

  beforeEach(async () => {
    desktop = useDesktopStore()
    fs = useFileSystemStore()
    dialogs = useWindowDialogStore()
    originalMounts = fs.mounts
    originallyRestored = fs.isRestored
    fs.mounts = [internal, external].map((id, i) => ({
      id, name: i ? 'External test drive' : 'Internal test drive', kind: i ? 'external' : 'internal',
      available: true, permission: 'granted', updatedAt: 0, createdAt: 0
    }))
    fs.isRestored = true
    directory = [entry(internal, '/', 'directory'), entry(external, '/', 'directory')]
    listeners = new Set()
    forbidden = new Set()
    vi.spyOn(fs, 'restoreMounts').mockResolvedValue()
    vi.spyOn(fs, 'subscribe').mockImplementation((listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    })
    vi.spyOn(fs, 'stat').mockImplementation(async (target) => {
      if (forbidden.has(target.mountId)) throw new DesktopFileSystemError('PERMISSION_DENIED', target.path)
      const found = directory.find(item => item.mountId === target.mountId && item.path === target.path)
      if (!found) throw new DesktopFileSystemError('NOT_FOUND', target.path)
      return { ...found }
    })
    vi.spyOn(fs, 'listDirectory').mockImplementation(async ({ mountId, path }) => directory.filter((item) => {
      if (item.mountId !== mountId || item.path === path) return false
      return item.path.slice(0, item.path.lastIndexOf('/') + 1) === (path === '/' ? '/' : path + '/')
    }))
    windowId = desktop.openWindow(desktop.apps.find(app => app.id === 'text-editor')!)
    host = await mountSuspended(WindowDialogHost, { props: { windowId } })
  })

  afterEach(() => {
    desktop.closeWindow(windowId)
    host.unmount()
    fs.mounts = originalMounts
    fs.isRestored = originallyRestored
    vi.restoreAllMocks()
  })

  it('retains ordered selections across drives and keeps valid selections after a move or revoked access', async () => {
    const one = entry(internal, '/one.txt')
    const two = entry(external, '/one.txt')
    const three = entry(external, '/three.txt')
    directory.push(one, two, three, entry(internal, '/image.png'))
    directory.at(-1)!.mime = 'image/png'
    const result = useFileDialog(windowId).openFiles({ initialDirectory: { mountId: internal, path: '/' }, formats: [textFormat] })
    await flushPromises()
    expect(host.findAll('.grid-item').map(item => item.text().trim())).toEqual(['one.txt'])
    await clickEntry('one.txt')
    const driveButton = host.get('button[title="External test drive"]')
    expect(driveButton.attributes('type')).toBe('button')
    await driveButton.trigger('click')
    await flushPromises()
    await clickEntry('one.txt')
    await clickEntry('three.txt')
    await clickEntry('three.txt')
    await flushPromises()
    expect(host.findAll('.file-dialog-selection li')).toHaveLength(2)
    expect(host.findAll('.file-dialog-selection li').map(item => item.text().trim())).toEqual([
      'Internal test drive:/one.txt', 'External test drive:/one.txt'
    ])

    forbidden.add(external)
    emit({ kind: 'mount-availability', mountId: external })
    await vi.waitFor(() => expect(host.findAll('.file-dialog-selection li .text-error')).toHaveLength(1))
    forbidden.delete(external)
    directory = directory.filter(item => item !== two)
    const moved = entry(external, '/moved.txt')
    directory.push(moved)
    emit({ kind: 'move', source: two, target: moved })
    await vi.waitFor(() => expect(host.findAll('.file-dialog-selection li .text-error')).toHaveLength(1))
    await host.findAll('.file-dialog-selection li button')[1]!.trigger('click')
    await vi.waitFor(() => expect(host.findAll('.grid-item').map(item => item.text().trim())).toContain('moved.txt'))
    await clickEntry('moved.txt')
    await flushPromises()
    await submitFile()
    await expect(result).resolves.toEqual([
      { mountId: internal, path: '/one.txt' }, { mountId: external, path: '/moved.txt' }
    ])
  })

  it('uses nested folder input, updates the expanded tree, and returns the selected directory', async () => {
    directory.push(entry(internal, '/A', 'directory'), entry(internal, '/file.txt'))
    const result = useFileDialog(windowId).openDirectory({ initialDirectory: { mountId: internal, path: '/' } })
    const mkdir = vi.spyOn(fs, 'mkdir').mockImplementation(async (ref) => {
      directory.push(entry(ref.mountId, ref.path, 'directory'))
      emit({ kind: 'create', target: ref })
    })
    await flushPromises()
    const expand = host.findAll('button[aria-expanded]').find(button => button.attributes('aria-label')?.includes('Internal test drive'))!
    await expand.trigger('click')
    await flushPromises()
    expect(host.find('button[title="A"]').exists()).toBe(true)

    await host.get('button:has(.i-lucide\\:folder-plus)').trigger('click')
    await flushPromises()
    const child = host.get('[role="dialog"]')
    expect(host.get('form.file-dialog').element.closest('[inert]')).toBeTruthy()
    await child.get('input').setValue('New')
    await child.get('form').trigger('submit')
    await vi.waitFor(() => expect(host.find('button[title="New"]').exists()).toBe(true))
    expect(mkdir).toHaveBeenCalledWith({ mountId: internal, path: '/New' }, false, true)
    await clickEntry('file.txt')
    await clickEntry('New')
    await flushPromises()
    await submitFile()
    await expect(result).resolves.toEqual({ mountId: internal, path: '/New' })

    const current = useFileDialog(windowId).openDirectory({ initialDirectory: { mountId: internal, path: '/A' } })
    await flushPromises()
    await submitFile()
    await expect(current).resolves.toEqual({ mountId: internal, path: '/A' })
  })

  it('requests overwrite for the completed path and never writes on approval or cancellation', async () => {
    const write = vi.spyOn(fs, 'writeFile').mockResolvedValue()
    const existing = entry(internal, '/existing.txt')
    directory.push(existing, entry(internal, '/folder.txt', 'directory'))
    const result = useFileDialog(windowId).saveFile({
      suggestedName: 'existing', initialDirectory: { mountId: internal, path: '/' }, formats: [textFormat]
    })
    await flushPromises()
    await submitFile()
    await flushPromises()
    expect(dialogs.activeFor(windowId)).toMatchObject({ kind: 'confirm', options: { destructive: true } })
    dialogs.cancel(dialogs.activeFor(windowId)!.id)
    await flushPromises()
    expect(host.find('form.file-dialog').exists()).toBe(true)
    await host.get('form.file-dialog input[data-dialog-initial], form.file-dialog [data-dialog-initial] input').setValue('folder')
    await submitFile()
    await flushPromises()
    expect(dialogs.activeFor(windowId)?.kind).toBe('file')
    await host.get('form.file-dialog input[data-dialog-initial], form.file-dialog [data-dialog-initial] input').setValue('existing')
    await submitFile()
    await flushPromises()
    const child = dialogs.activeFor(windowId)!.id
    existing.lastModified = 12
    emit({ kind: 'update', target: existing })
    dialogs.submit(child)
    await flushPromises()
    expect(dialogs.activeFor(windowId)?.kind).toBe('file')
    await submitFile()
    await flushPromises()
    dialogs.submit(dialogs.activeFor(windowId)!.id)
    await expect(result).resolves.toEqual({ file: { mountId: internal, path: '/existing.txt' }, format: textFormat, overwrite: true })
    expect(write).not.toHaveBeenCalled()
  })

  it('shares the Files listing while preserving tab locations and file management', async () => {
    const folder = entry(internal, '/Folder', 'directory')
    const file = entry(internal, '/Folder/Original.txt')
    directory.push(folder, file)
    const rename = vi.spyOn(fs, 'rename').mockImplementation(async (ref, name) => {
      const renamed = entry(ref.mountId, '/Folder/' + name)
      directory = directory.filter(item => item !== file).concat(renamed)
      emit({ kind: 'rename', source: ref, target: renamed })
    })
    const owner = desktop.openWindow(desktop.apps.find(app => app.id === 'file-manager')!)
    const files = await mountSuspended(FileManager, { props: { windowId: owner } })
    try {
      await vi.waitFor(() => expect(files.get('.grid-item').text()).toBe('Folder'))
      await files.get('.grid-item').trigger('dblclick')
      await vi.waitFor(() => expect(files.get('.grid-item').text()).toBe('Original.txt'))
      await files.get('.tab-add-btn').trigger('click')
      const tabs = files.findAll('.tab-item')
      expect(tabs).toHaveLength(2)
      expect(tabs.map(tab => tab.get('.tab-label').text())).toEqual(['Folder', 'Folder'])

      await files.get('.grid-item').trigger('contextmenu')
      await flushPromises()
      const renameItem = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
        .find(item => item.textContent?.trim() === 'Rename')
      expect(renameItem).toBeDefined()
      renameItem?.click()
      await flushPromises()
      const request = dialogs.activeFor(owner)
      expect(request?.kind).toBe('prompt')
      dialogs.submit(request!.id, 'Renamed.txt')
      await vi.waitFor(() => expect(files.get('.grid-item').text()).toBe('Renamed.txt'))
      expect(rename).toHaveBeenCalledWith(file, 'Renamed.txt')
    } finally {
      desktop.closeWindow(owner)
      files.unmount()
    }
  })

  it('blocks custom file paste behind a dialog and accepts it again when the dialog closes', async () => {
    const owner = desktop.openWindow(desktop.apps.find(app => app.id === 'file-manager')!)
    const clipboard = useClipboardStore()
    const source = { mountId: external, path: '/Shared.txt' }
    const clip = clipboard.copyFiles([source.path], { mountId: source.mountId })
    const copy = vi.spyOn(fs, 'copy').mockResolvedValue()
    const files = await mountSuspended(FileManager, { props: { windowId: owner } })
    const paste = () => window.dispatchEvent(new CustomEvent('txun:clipboard-paste-files', {
      detail: { entry: clip, target: files.get('.file-manager').element }
    }))
    try {
      const result = useFileDialog(owner).openDirectory()
      paste()
      await flushPromises()
      expect(copy).not.toHaveBeenCalled()
      dialogs.cancel(dialogs.activeFor(owner)!.id)
      await expect(result).resolves.toBeNull()
      paste()
      await vi.waitFor(() => expect(copy).toHaveBeenCalledWith(
        source, { mountId: internal, path: '/Shared.txt' }, expect.objectContaining({ overwrite: false })
      ))
    } finally {
      clipboard.removeEntry(clip.id)
      desktop.closeWindow(owner)
      files.unmount()
    }
  })

  it('ignores an obsolete asynchronous read after closing an owner', async () => {
    let complete!: (entry: FileSystemEntry) => void
    vi.mocked(fs.stat).mockImplementationOnce(() => new Promise((resolve) => {
      complete = resolve
    }))
    const first = useFileDialog(windowId).openDirectory({ initialDirectory: { mountId: external, path: '/' } })
    await vi.waitFor(() => expect(complete).toBeTypeOf('function'))
    desktop.closeWindow(windowId)
    await expect(first).resolves.toBeNull()
    const second = desktop.openWindow(desktop.apps.find(app => app.id === 'text-editor')!)
    const otherHost = await mountSuspended(WindowDialogHost, { props: { windowId: second } })
    try {
      const other = useFileDialog(second).openDirectory({ initialDirectory: { mountId: internal, path: '/' } })
      complete(entry(external, '/', 'directory'))
      await flushPromises()
      await otherHost.get('form.file-dialog').trigger('submit')
      await expect(other).resolves.toEqual({ mountId: internal, path: '/' })
    } finally {
      desktop.closeWindow(second)
      otherHost.unmount()
    }
  })
})

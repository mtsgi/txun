import { createPinia, disposePinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useFileDialogStore } from '../../layers/core/app/stores/file-dialog'
import { DEFAULT_MOUNT_ID, useFileSystemStore } from '../../layers/core/app/stores/filesystem'
import { useDesktopStore } from '../../layers/core/app/stores/desktop'
import { useFileDialog } from '../../layers/core/app/composables/useFileDialog'
import { useWindowDialogStore } from '../../layers/core/app/stores/window-dialog'
import { matchesFileDialogFormat, resolveFileSaveName } from '../../layers/core/app/utils/file-dialog'
import type { FileRef, FileSystemEntry } from '../../layers/core/app/utils/filesystem-types'

const { saved } = vi.hoisted(() => ({ saved: new Map<string, FileRef>() }))
vi.mock('../../layers/core/app/composables/useDesktopStorage', () => ({
  useDesktopStorage: () => ({
    saveState: async (key: string, value: FileRef) => saved.set(key, value),
    loadState: async (key: string) => saved.get(key) ?? null
  })
}))

describe('file dialog API and persistence', () => {
  let pinia: ReturnType<typeof createPinia>
  const internal = { mountId: DEFAULT_MOUNT_ID, path: '/' }
  const external = { mountId: 'external', path: '/Shared' }
  const explicit = { ...internal, path: '/Documents' }

  function setup() {
    pinia = createPinia()
    setActivePinia(pinia)
    const fs = useFileSystemStore()
    vi.spyOn(fs, 'restoreMounts').mockResolvedValue()
    return vi.spyOn(fs, 'stat').mockImplementation(async ref => ({ ...ref, kind: 'directory', name: ref.path }))
  }

  beforeEach(() => {
    saved.clear()
    setup()
  })
  afterEach(() => disposePinia(pinia))

  it('restores a confirmed, drive-aware folder on a new Pinia instance and falls back if unavailable', async () => {
    await useFileDialogStore().remember('notes', external)
    disposePinia(pinia)
    const stat = setup()
    const reloaded = useFileDialogStore()
    await expect(reloaded.initialDirectory('notes')).resolves.toEqual(external)
    await expect(reloaded.initialDirectory('notes', explicit)).resolves.toEqual(explicit)
    await expect(reloaded.initialDirectory('other')).resolves.toEqual(internal)
    stat.mockRejectedValueOnce(new Error('Permission revoked'))
    await expect(reloaded.initialDirectory('notes')).resolves.toEqual(internal)
  })

  it('returns operation-specific results and cancels requests for closed owners', async () => {
    const desktop = useDesktopStore()
    const owner = desktop.openWindow({
      id: 'notes', name: 'Notes', nameKey: 'notes', icon: 'notes', component: 'Notes', defaultHeight: 480, defaultWidth: 640
    })
    const api = useFileDialog(owner)
    const dialogs = useWindowDialogStore()
    const selection = api.openFiles()
    dialogs.finishFile(dialogs.activeFor(owner)!.id, [explicit, external])
    await expect(selection).resolves.toEqual([explicit, external])
    const save = api.saveFile()
    desktop.closeWindow(owner)
    await expect(save).resolves.toBeNull()
    await expect(api.openFile()).resolves.toBeNull()
    await expect(api.openDirectory()).resolves.toBeNull()
  })
})

describe('file dialog formats', () => {
  const image: FileSystemEntry = { mountId: 'drive', path: '/Picture.JPG', name: 'Picture.JPG', kind: 'file', mime: ' IMAGE/JPEG; x=1' }
  const format = { id: 'jpeg', label: 'JPEG', extensions: ['.JPG', 'JPEG'], defaultExtension: '.jpg' }

  it('matches normalized extensions, exact MIME, MIME wildcards and explicit all files', () => {
    expect(matchesFileDialogFormat(image, format)).toBe(true)
    for (const mime of ['image/jpeg', 'image/*', '*/*']) {
      expect(matchesFileDialogFormat(image, { id: mime, label: mime, mimeTypes: [mime] })).toBe(true)
    }
    const audio = { id: 'audio', label: 'Audio', mimeTypes: ['audio/*'] }
    expect(matchesFileDialogFormat(image, audio)).toBe(false)
    expect(matchesFileDialogFormat({ ...image, kind: 'directory' }, audio)).toBe(true)
    expect(matchesFileDialogFormat({ ...image, mime: undefined }, { id: 'all', label: 'All', allFiles: true })).toBe(true)
  })

  it('completes only missing extensions, preserves a mismatch and rejects invalid paths', () => {
    expect(resolveFileSaveName(' Picture ', format)).toEqual({ name: 'Picture.jpg', valid: true, mismatch: false })
    expect(resolveFileSaveName('Picture.JPEG', format)).toEqual({ name: 'Picture.JPEG', valid: true, mismatch: false })
    expect(resolveFileSaveName('Picture.bin', format)).toEqual({ name: 'Picture.bin', valid: true, mismatch: true })
    expect(resolveFileSaveName('Picture', { id: 'all', label: 'All', allFiles: true }).name).toBe('Picture')
    expect(resolveFileSaveName('a/b', format).valid).toBe(false)
  })
})

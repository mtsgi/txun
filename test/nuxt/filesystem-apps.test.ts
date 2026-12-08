import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_MOUNT_ID, useFileSystemStore } from '#layers/txunos-core/app/stores/filesystem'
import type { FileSystemMount } from '#layers/txunos-core/app/stores/filesystem'
import TerminalApp from '#layers/txunos-terminal/app/components/apps/TerminalApp.vue'
import { findTerminalDrive, quoteTerminal, terminalFileRef, tokenizeTerminal, transferTerminalArgs } from '#layers/txunos-terminal/app/utils/terminal-path'
import { importFileList } from '#layers/txunos-file-manager/app/utils/file-import'
import { writeZipArchive } from '#layers/txunos-file-manager/app/utils/file-export'

const drive = (id: string, name: string): FileSystemMount => ({
  id, name, kind: 'internal', available: true, permission: 'granted', updatedAt: 0, createdAt: 0
})

afterEach(() => vi.restoreAllMocks())

describe('Drive-aware Terminal', () => {
  it('resolves names and IDs, rejects ambiguous names, and parses quoted paths and flags', () => {
    const drives = [drive('a', 'My Drive'), drive('b', 'My Drive'), drive('c', 'Other Drive')]
    const current = { mountId: 'a', path: '/Documents' }
    expect(() => findTerminalDrive(drives, 'My Drive')).toThrow(expect.objectContaining({ code: 'AMBIGUOUS_MOUNT' }))
    expect(terminalFileRef('b:/folder/note.txt', current, drives)).toEqual({ mountId: 'b', path: '/folder/note.txt' })
    expect(terminalFileRef('Other Drive:/a b', current, drives)).toEqual({ mountId: 'c', path: '/a b' })
    const quoted = quoteTerminal('Other Drive:/note "one".txt')
    const [, ...args] = tokenizeTerminal(`cp -f ${quoted} 'file two'`).map(token => token.value)
    expect(transferTerminalArgs(args)).toEqual({ paths: ['Other Drive:/note "one".txt', 'file two'], overwrite: true })
    expect(tokenizeTerminal('ls "Other D', true).at(-1)?.value).toBe('Other D')
  })

  it('keeps independent working drives and passes explicit references to copy and completion', async () => {
    const fs = useFileSystemStore()
    const previous = [...fs.mounts]
    fs.mounts = [drive(DEFAULT_MOUNT_ID, 'TxunOS'), drive('other', 'Other Drive')]
    vi.spyOn(fs, 'restoreMounts').mockResolvedValue()
    const list = vi.spyOn(fs, 'listDirectory').mockImplementation(async ({ mountId, path }) =>
      path === '/' && mountId === 'other' ? [{ mountId, path: '/Folder One', name: 'Folder One', kind: 'directory' }] : [])
    const copy = vi.spyOn(fs, 'copy').mockResolvedValue()
    const first = await mountSuspended(TerminalApp, { props: { windowId: 'fs-terminal-first' } })
    const second = await mountSuspended(TerminalApp, { props: { windowId: 'fs-terminal-second' } })
    try {
      const input = first.get('input')
      await input.setValue('cd "Other Drive:/Folder One"')
      await input.trigger('keydown', { key: 'Enter' })
      await flushPromises()
      expect(first.get('.mount-label').text()).toBe('Other Drive:/Folder One')
      expect(second.get('.mount-label').text()).toBe('TxunOS:/')
      await input.setValue('cp -f "TxunOS:/one" two')
      await input.trigger('keydown', { key: 'Enter' })
      await flushPromises()
      expect(copy).toHaveBeenCalledWith(
        { mountId: DEFAULT_MOUNT_ID, path: '/one' },
        { mountId: 'other', path: '/Folder One/two' },
        { overwrite: true }
      )
      await input.setValue('cd "Other Drive:/Fo')
      await flushPromises()
      expect(list).toHaveBeenCalledWith({ mountId: 'other', path: '/' })
      await input.trigger('keydown', { key: 'Tab' })
      expect((input.element as HTMLInputElement).value).toBe('cd "Other Drive:/Folder One/"')
      fs.mounts = [drive(DEFAULT_MOUNT_ID, 'TxunOS')]
      await flushPromises()
      expect(first.get('.mount-label').text()).toContain('other:/Folder One')
      expect(second.get('.mount-label').text()).toBe('TxunOS:/')
    } finally {
      first.unmount()
      second.unmount()
      fs.mounts = previous
    }
  })
})

describe('File import and export', () => {
  it('preserves imported folder hierarchy and rejects traversal paths', () => {
    const file = new File(['data'], 'note.txt')
    Object.defineProperty(file, 'webkitRelativePath', { value: 'Folder/Sub/note.txt' })
    expect(importFileList([file])).toEqual([
      { kind: 'directory', name: 'Folder', children: [
        { kind: 'directory', name: 'Sub', children: [{ kind: 'file', name: 'note.txt', file }] }
      ] }
    ])
    const invalid = new File(['data'], 'note.txt')
    Object.defineProperty(invalid, 'webkitRelativePath', { value: 'Folder/../note.txt' })
    expect(() => importFileList([invalid])).toThrow(expect.objectContaining({ code: 'INVALID_PATH' }))
  })

  it('writes recoverable ZIP contents and empty directories to a stream', async () => {
    const { ZipReader, Uint8ArrayReader, TextWriter } = await import('@zip.js/zip.js')
    const chunks: Uint8Array[] = []
    const output = new WritableStream<Uint8Array>({
      write(chunk) {
        chunks.push(Uint8Array.from(chunk))
      }
    })
    const root = { mountId: DEFAULT_MOUNT_ID, path: '/Root', kind: 'directory', name: 'Root' } as const
    const file = { ...root, path: '/Root/note.txt', kind: 'file', name: 'note.txt' } as const
    const empty = { ...root, path: '/Root/Empty', name: 'Empty' } as const
    await writeZipArchive({
      listDirectory: async ({ path }) => path === root.path ? [file, empty] : [],
      readFileBlob: async () => new File(['archive data'], 'note.txt')
    }, [root], output, { signal: new AbortController().signal, onProgress: vi.fn() })
    const merged = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0))
    let offset = 0
    for (const chunk of chunks) {
      merged.set(chunk, offset)
      offset += chunk.length
    }
    const reader = new ZipReader(new Uint8ArrayReader(merged))
    try {
      const entries = await reader.getEntries()
      expect(entries.map(entry => entry.filename)).toEqual(['Root/', 'Root/note.txt', 'Root/Empty/'])
      const archived = entries.find(entry => !entry.directory)
      expect(await archived?.getData?.(new TextWriter())).toBe('archive data')
    } finally {
      await reader.close()
    }
  })
})

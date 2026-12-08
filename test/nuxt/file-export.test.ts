import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DirectoryHandle } from '#layers/txunos-core/app/utils/filesystem-types'
import { recoverZipExports, zipExportLock } from '#layers/txunos-core/app/utils/filesystem-export-cache'
import * as storage from '#layers/txunos-core/app/utils/filesystem-storage'
import { exportZip } from '#layers/txunos-file-manager/app/utils/file-export'

const entry = { kind: 'file', mountId: 'drive', name: 'note.txt', path: '/note.txt' } as const
const fs = {
  listDirectory: async () => [],
  readFileBlob: async () => new File(['sample contents'], entry.name)
}
const options = () => ({ signal: new AbortController().signal, onProgress: vi.fn() })

function makeCache() {
  const files = new Map<string, BlobPart[]>()
  const abort = vi.fn()
  const removeEntry = vi.fn(async (name: string) => {
    files.delete(name)
  })
  const cache = {
    async* entries() {
      for (const name of files.keys()) yield [name, { kind: 'file' }]
      yield ['export-69bf3565-d981-439a-88d4-8323b88127dd.zip', { kind: 'directory' }]
    },
    async getFileHandle(name: string) {
      const chunks: BlobPart[] = []
      files.set(name, chunks)
      return {
        createWritable: async () => new WritableStream<ArrayBuffer>({
          write: (chunk) => {
            chunks.push(chunk)
          },
          abort
        }),
        getFile: async () => new File(chunks, name)
      }
    },
    removeEntry
  }
  const namespace = { getDirectoryHandle: async () => cache } as unknown as DirectoryHandle
  return { files, namespace, abort, removeEntry }
}

function mockLocks() {
  const active = new Set<string>()
  const request = async (name: string, optionsOrCallback: LockOptions | LockGrantedCallback<unknown>, callback?: LockGrantedCallback<unknown>) => {
    const granted = typeof optionsOrCallback === 'function' ? optionsOrCallback : callback!
    if (active.has(name)) return await granted(null)
    active.add(name)
    try {
      return await granted({ name, mode: 'exclusive' } as Lock)
    } finally {
      active.delete(name)
    }
  }
  vi.stubGlobal('navigator', { storage: { getDirectory: vi.fn() }, locks: { request } })
  return active
}

describe('OPFS ZIP staging', () => {
  let cache: ReturnType<typeof makeCache>
  let activeLocks: Set<string>
  let retire: Array<() => void>
  let archive: Blob | undefined
  const downloadClick = vi.fn()
  const revoke = vi.fn()

  beforeEach(() => {
    cache = makeCache()
    activeLocks = mockLocks()
    retire = []
    archive = undefined
    downloadClick.mockClear()
    revoke.mockClear()
    vi.spyOn(storage, 'openOpfsNamespace').mockResolvedValue(cache.namespace)
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      if (blob instanceof Blob) archive = blob
      return 'blob:archive'
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revoke)
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(downloadClick)
    const schedule = window.setTimeout.bind(window) as typeof globalThis.setTimeout
    vi.spyOn(window, 'setTimeout').mockImplementation((handler, delay, ...args) => {
      if (delay === 60_000 && typeof handler === 'function') {
        retire.push(() => handler(...args))
        return 0 as unknown as ReturnType<typeof globalThis.setTimeout>
      }
      return schedule(handler, delay, ...args)
    })
  })

  afterEach(() => {
    for (const release of retire) release()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('downloads a readable ZIP, revokes the URL before deleting, and leaves active files during recovery', async () => {
    await exportZip(fs, [entry], options())
    expect(downloadClick).toHaveBeenCalledOnce()
    expect(cache.files.size).toBe(1)
    const name = [...cache.files.keys()][0]!
    expect(activeLocks.has(zipExportLock(name))).toBe(true)
    expect(revoke).not.toHaveBeenCalled()
    const interrupted = 'export-84bf3565-d981-439a-88d4-8323b88127dd.zip'
    cache.files.set(interrupted, [])
    cache.files.set('unrelated.txt', [])
    await recoverZipExports(cache.namespace)
    expect(cache.files.has(interrupted)).toBe(false)
    expect(cache.files.has(name)).toBe(true)

    const { ZipReader, BlobReader, TextWriter } = await import('@zip.js/zip.js')
    const reader = new ZipReader(new BlobReader(archive!))
    try {
      const [file] = await reader.getEntries()
      expect(file?.filename).toBe('note.txt')
      if (!file || file.directory) throw new Error('Expected a file entry in the ZIP')
      expect(await file.getData?.(new TextWriter())).toBe('sample contents')
    } finally {
      await reader.close()
    }
    retire.shift()?.()
    await vi.waitFor(() => expect(cache.files.has(name)).toBe(false))
    expect(revoke).toHaveBeenCalledWith('blob:archive')
    expect(revoke.mock.invocationCallOrder[0]).toBeLessThan(cache.removeEntry.mock.invocationCallOrder[1]!)
    expect(cache.files.has('unrelated.txt')).toBe(true)
  })

  it('removes a failed staging file and keeps a concurrent export safe while generating and after handoff', async () => {
    const reading = Promise.withResolvers<File>()
    const failed = new Error('Read failed')
    const readingFile = vi.fn(() => reading.promise)
    const pending = exportZip({ ...fs, readFileBlob: readingFile }, [entry], options())
    await vi.waitFor(() => expect(readingFile).toHaveBeenCalledOnce())
    const activeFile = [...cache.files.keys()][0]!
    await expect(exportZip({
      ...fs,
      readFileBlob: async () => {
        throw failed
      }
    }, [entry], options()))
      .rejects.toBe(failed)
    expect(cache.abort).toHaveBeenCalledOnce()
    await recoverZipExports(cache.namespace)
    expect([...cache.files.keys()]).toEqual([activeFile])

    reading.resolve(await fs.readFileBlob())
    await pending
    await recoverZipExports(cache.namespace)
    expect([...cache.files.keys()]).toEqual([activeFile])
    retire.shift()?.()
    await vi.waitFor(() => expect(cache.files.size).toBe(0))
  })

  it('cleans up a cancelled archive before download handoff', async () => {
    const controller = new AbortController()
    await expect(exportZip({
      ...fs,
      readFileBlob: async () => {
        controller.abort()
        return await fs.readFileBlob()
      }
    }, [entry], { ...options(), signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(downloadClick).not.toHaveBeenCalled()
    expect(cache.files.size).toBe(0)
  })
})

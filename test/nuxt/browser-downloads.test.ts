import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDesktopStore, useFileSystemStore } from '#imports'
import { DesktopFileSystemError } from '#layers/txunos-core/app/utils/filesystem-types'
import type { FileRef, FileWriteOptions } from '#layers/txunos-core/app/utils/filesystem-types'
import { useBrowserStore } from '#layers/txunos-browser/app/stores/browser'

async function readWriteInput(input: string | Blob | ReadableStream<Uint8Array>, options?: FileWriteOptions): Promise<Uint8Array> {
  if (typeof input === 'string') {
    const bytes = new TextEncoder().encode(input)
    options?.onProgress?.(bytes.byteLength)
    return bytes
  }
  if (input instanceof Blob) {
    const bytes = new Uint8Array(await input.arrayBuffer())
    options?.onProgress?.(bytes.byteLength)
    return bytes
  }
  const reader = input.getReader()
  const parts: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      options?.signal?.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        parts.push(value)
        total += value.byteLength
        options?.onProgress?.(total)
      }
    }
  } finally {
    reader.releaseLock()
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.byteLength
  }
  return out
}

function createVirtualFs(initialFiles: Record<string, string> = {}) {
  const files = new Map<string, Uint8Array>()
  for (const [path, text] of Object.entries(initialFiles)) {
    files.set(path, new TextEncoder().encode(text))
  }
  return {
    files,
    readText: (path: string) => new TextDecoder().decode(files.get(path) ?? new Uint8Array())
  }
}

describe('Browser downloads — existing file protection, concurrency, streaming, and error safety', () => {
  let desktop: ReturnType<typeof useDesktopStore>
  let browser: ReturnType<typeof useBrowserStore>
  let fs: ReturnType<typeof useFileSystemStore>

  beforeEach(async () => {
    vi.stubGlobal('indexedDB', new IDBFactory())
    vi.stubGlobal('IDBKeyRange', IDBKeyRange)
    desktop = useDesktopStore()
    browser = useBrowserStore()
    fs = useFileSystemStore()
    browser.isInitialized = false
    browser.downloads = []
    browser.windowBuckets = {}
    vi.spyOn(fs, 'restoreMounts').mockResolvedValue()
    fs.mounts = [{
      id: 'txunos-default',
      name: 'Built-in Drive',
      kind: 'internal',
      permission: 'granted',
      available: true,
      createdAt: 0,
      updatedAt: 0
    }]
    fs.isRestored = true
    await browser.initialize()
  })

  afterEach(() => {
    for (const win of desktop.windows.slice()) desktop.closeWindow(win.id)
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('preserves existing files by defaulting to numbered aliases for both local and external downloads', async () => {
    const vfs = createVirtualFs({
      '/Downloads/report.txt': 'ORIGINAL_CONTENT',
      '/site/report.txt': 'LOCAL_NEW_CONTENT'
    })
    vi.spyOn(fs, 'mkdir').mockResolvedValue()
    vi.spyOn(fs, 'exists').mockImplementation(async ref => vfs.files.has(ref.path))
    vi.spyOn(fs, 'readFileBlob').mockImplementation(async (ref) => {
      const data = vfs.files.get(ref.path)
      if (!data) throw new DesktopFileSystemError('NOT_FOUND', 'Not found', ref.path)
      return new File([data.slice()], ref.path.split('/').pop() || 'file', { type: 'text/plain' })
    })
    const writeSpy = vi.spyOn(fs, 'writeFile').mockImplementation(async (ref: FileRef, input, options) => {
      if (vfs.files.has(ref.path) && !options?.overwrite) {
        throw new DesktopFileSystemError('ALREADY_EXISTS', 'Exists', ref.path)
      }
      vfs.files.set(ref.path, await readWriteInput(input, options))
    })

    // 1. Local download when /Downloads/report.txt already exists
    const localDl = await browser.startDownload({
      url: 'txun://local/txunos-default/site/~/report.txt'
    })
    expect(localDl.status).toBe('completed')
    expect(localDl.filename).toBe('report (1).txt')
    expect(localDl.targetRef.path).toBe('/Downloads/report (1).txt')
    expect(vfs.readText('/Downloads/report.txt')).toBe('ORIGINAL_CONTENT')
    expect(vfs.readText('/Downloads/report (1).txt')).toBe('LOCAL_NEW_CONTENT')
    expect(writeSpy.mock.calls[0]?.[2]?.overwrite).toBe(false)

    // 2. External download with the same name saves as report (2).txt and keeps earlier files untouched
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('EXT_PART_1_'))
          controller.enqueue(new TextEncoder().encode('EXT_PART_2'))
          controller.close()
        }
      }),
      { status: 200, headers: { 'content-length': '21' } }
    )))

    const extDl = await browser.startDownload({
      url: 'https://cdn.example.test/files/report.txt'
    })
    expect(extDl.status).toBe('completed')
    expect(extDl.filename).toBe('report (2).txt')
    expect(extDl.targetRef.path).toBe('/Downloads/report (2).txt')
    expect(extDl.receivedBytes).toBe(21)
    expect(vfs.readText('/Downloads/report.txt')).toBe('ORIGINAL_CONTENT')
    expect(vfs.readText('/Downloads/report (1).txt')).toBe('LOCAL_NEW_CONTENT')
    expect(vfs.readText('/Downloads/report (2).txt')).toBe('EXT_PART_1_EXT_PART_2')

    // Confirm streaming input (ReadableStream, not a buffered Blob) was passed directly to fs.writeFile
    const externalWriteInput = writeSpy.mock.calls[1]?.[1]
    expect(externalWriteInput).toBeInstanceOf(ReadableStream)
  })

  it('allocates distinct filenames across concurrent parallel downloads and retries atomic ALREADY_EXISTS races without consuming the stream', async () => {
    const vfs = createVirtualFs({
      '/site/bundle.bin': 'PAYLOAD_A'
    })
    vi.spyOn(fs, 'mkdir').mockResolvedValue()
    // Simulate a TOCTOU race where fs.exists initially returns false for the first attempt,
    // and another writer creates /Downloads/race.txt just before fs.writeFile executes.
    let simulatedExternalRace = true
    vi.spyOn(fs, 'exists').mockImplementation(async (ref) => {
      if (ref.path === '/Downloads/race.txt' && simulatedExternalRace) {
        return false
      }
      return vfs.files.has(ref.path)
    })
    vi.spyOn(fs, 'readFileBlob').mockImplementation(async (ref) => {
      const data = vfs.files.get(ref.path) ?? new Uint8Array()
      return new File([data.slice()], ref.path.split('/').pop() || 'file', { type: 'application/octet-stream' })
    })
    vi.spyOn(fs, 'writeFile').mockImplementation(async (ref: FileRef, input, options) => {
      if (ref.path === '/Downloads/race.txt' && simulatedExternalRace) {
        simulatedExternalRace = false
        vfs.files.set('/Downloads/race.txt', new TextEncoder().encode('PREEMPTED_BY_OTHER_TAB'))
        throw new DesktopFileSystemError('ALREADY_EXISTS', 'Destination already exists', ref.path)
      }
      if (vfs.files.has(ref.path) && !options?.overwrite) {
        throw new DesktopFileSystemError('ALREADY_EXISTS', 'Destination already exists', ref.path)
      }
      await new Promise(resolve => setTimeout(resolve, 10))
      vfs.files.set(ref.path, await readWriteInput(input, options))
    })

    // Parallel local downloads of the exact same filename
    const [d1, d2, d3] = await Promise.all([
      browser.startDownload({ url: 'txun://local/txunos-default/site/~/bundle.bin' }),
      browser.startDownload({ url: 'txun://local/txunos-default/site/~/bundle.bin' }),
      browser.startDownload({ url: 'txun://local/txunos-default/site/~/bundle.bin' })
    ])
    expect([d1.status, d2.status, d3.status]).toEqual(['completed', 'completed', 'completed'])
    const paths = new Set([d1.targetRef.path, d2.targetRef.path, d3.targetRef.path])
    expect(paths).toEqual(new Set([
      '/Downloads/bundle.bin',
      '/Downloads/bundle (1).bin',
      '/Downloads/bundle (2).bin'
    ]))

    // External streaming download that hits ALREADY_EXISTS before reading stream retries as race (1).txt
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('STREAM_SURVIVED_RETRY'))
          controller.close()
        }
      }),
      { status: 200 }
    )))

    const raceDl = await browser.startDownload({ url: 'https://cdn.example.test/race.txt' })
    expect(raceDl.status).toBe('completed')
    expect(raceDl.targetRef.path).toBe('/Downloads/race (1).txt')
    expect(vfs.readText('/Downloads/race.txt')).toBe('PREEMPTED_BY_OTHER_TAB')
    expect(vfs.readText('/Downloads/race (1).txt')).toBe('STREAM_SURVIVED_RETRY')
  })

  it('supports explicit prompt confirmation (cancel, rename, overwrite) without touching existing files unless confirmed', async () => {
    const vfs = createVirtualFs({
      '/Downloads/doc.txt': 'KEEP_ME',
      '/site/doc.txt': 'UPDATED_DOC'
    })
    vi.spyOn(fs, 'mkdir').mockResolvedValue()
    vi.spyOn(fs, 'exists').mockImplementation(async ref => vfs.files.has(ref.path))
    vi.spyOn(fs, 'readFileBlob').mockImplementation(async ref => new File([(vfs.files.get(ref.path) ?? new Uint8Array()).slice()], ref.path.split('/').pop() || 'file'))
    vi.spyOn(fs, 'writeFile').mockImplementation(async (ref: FileRef, input, options) => {
      if (vfs.files.has(ref.path) && !options?.overwrite) {
        throw new DesktopFileSystemError('ALREADY_EXISTS', 'Exists', ref.path)
      }
      vfs.files.set(ref.path, await readWriteInput(input, options))
    })

    // 1. Prompt -> cancel
    const cancelled = await browser.startDownload({
      url: 'txun://local/txunos-default/site/~/doc.txt',
      conflictStrategy: 'prompt',
      confirmOverwrite: async () => 'cancel'
    })
    expect(cancelled.status).toBe('cancelled')
    expect(vfs.readText('/Downloads/doc.txt')).toBe('KEEP_ME')

    // 2. Prompt -> rename
    const renamed = await browser.startDownload({
      url: 'txun://local/txunos-default/site/~/doc.txt',
      conflictStrategy: 'prompt',
      confirmOverwrite: async () => 'rename'
    })
    expect(renamed.status).toBe('completed')
    expect(renamed.targetRef.path).toBe('/Downloads/doc (1).txt')
    expect(vfs.readText('/Downloads/doc.txt')).toBe('KEEP_ME')
    expect(vfs.readText('/Downloads/doc (1).txt')).toBe('UPDATED_DOC')

    // 3. Prompt -> explicit overwrite
    const overwritten = await browser.startDownload({
      url: 'txun://local/txunos-default/site/~/doc.txt',
      conflictStrategy: 'prompt',
      confirmOverwrite: async () => 'overwrite'
    })
    expect(overwritten.status).toBe('completed')
    expect(overwritten.targetRef.path).toBe('/Downloads/doc.txt')
    expect(vfs.readText('/Downloads/doc.txt')).toBe('UPDATED_DOC')
  })

  it('preserves existing files on download cancellation, HTTP failure, and mid-stream write failure', async () => {
    const vfs = createVirtualFs({
      '/Downloads/data.bin': 'SAFE_EXISTING_BYTES'
    })
    vi.spyOn(fs, 'mkdir').mockResolvedValue()
    vi.spyOn(fs, 'exists').mockImplementation(async ref => vfs.files.has(ref.path))

    // 1. Cancellation mid-stream (even under explicit overwrite mode) must not corrupt existing file
    let streamCancelled = false
    let streamStarted = false
    vi.spyOn(fs, 'writeFile').mockImplementation(async (_ref, input, options) => {
      await readWriteInput(input, options)
    })

    vi.stubGlobal('fetch', vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          streamStarted = true
          controller.enqueue(new TextEncoder().encode('PARTIAL'))
          init?.signal?.addEventListener('abort', () => {
            streamCancelled = true
            controller.error(new DOMException('Aborted', 'AbortError'))
          })
        },
        cancel() {
          streamCancelled = true
        }
      })
      return Promise.resolve(new Response(stream, { status: 200 }))
    }))

    const cancelPromise = browser.startDownload({
      url: 'https://cdn.example.test/data.bin',
      conflictStrategy: 'overwrite'
    })
    await vi.waitFor(() => expect(streamStarted).toBe(true))
    browser.cancelDownload(browser.downloads[0]!.id)
    const cancelledDl = await cancelPromise
    expect(cancelledDl.status).toBe('cancelled')
    expect(streamCancelled).toBe(true)
    expect(vfs.readText('/Downloads/data.bin')).toBe('SAFE_EXISTING_BYTES')

    // 2. HTTP 500 failure
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Server error', { status: 500, statusText: 'Internal Server Error' })))
    const httpFail = await browser.startDownload({ url: 'https://cdn.example.test/data.bin' })
    expect(httpFail.status).toBe('failed')
    expect(httpFail.error).toContain('500')
    expect(vfs.readText('/Downloads/data.bin')).toBe('SAFE_EXISTING_BYTES')

    // 3. Write failure mid-stream (disk full / write error) leaves existing file untouched and cancels unread stream
    let failedStreamCancelled = false
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.enqueue(new TextEncoder().encode('CHUNK'))
        },
        cancel() {
          failedStreamCancelled = true
        }
      }),
      { status: 200 }
    )))
    vi.spyOn(fs, 'writeFile').mockRejectedValue(new DesktopFileSystemError('WRITE_FAILED', 'Disk full', '/Downloads/data (1).bin'))

    const writeFail = await browser.startDownload({ url: 'https://cdn.example.test/data.bin' })
    expect(writeFail.status).toBe('failed')
    expect(failedStreamCancelled).toBe(true)
    expect(vfs.readText('/Downloads/data.bin')).toBe('SAFE_EXISTING_BYTES')
  })
})

import { ref, readonly } from 'vue'
import type { FileSystemEntry, FileSystemChange } from '../utils/filesystem-types'
import { normalizeFsPath } from '../utils/filesystem-path'
import { encode, resize, type Preview } from '../utils/thumbnail-image'
import { thumbnailCache, thumbnailId, thumbnailLimit } from '../utils/thumbnail-cache'
import { affectsFileRef } from './useFileBrowser'
import { onStorageClear } from './useAppStorage'
import { useFileSystemStore } from '../stores/filesystem'

/** 対応形式の種類を判定する。ディレクトリの中身は取得しない。 */
export function thumbnailKind(entry: FileSystemEntry) {
  if (entry.kind !== 'file') return
  if (/\.(mp4|webm|mov|m4v|ogv|mkv)$/i.test(entry.name)) return 'video'
  if (/\.(avif|png|jpe?g|webp|gif|bmp|ico)$/i.test(entry.name)) return 'image'
}

/** ドライブ・正規化パス・版・生成条件を結合した識別子。 */
export function thumbnailKey(entry: FileSystemEntry) {
  return JSON.stringify([entry.mountId, normalizeFsPath(entry.path), entry.size, entry.lastModified, '256-webp-v2'])
}

async function frame(file: File, signal: AbortSignal) {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  const url = URL.createObjectURL(file)
  try {
    await new Promise<void>((resolve, reject) => {
      video.onerror = () => reject(new Error('Unsupported video'))
      video.onloadeddata = () => {
        if (!Number.isFinite(video.duration) || video.duration <= 0) return resolve()
        video.onseeked = () => resolve()
        video.currentTime = Math.min(1, video.duration / 3)
      }
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      video.src = url
    })
    return {
      ...(await encode(video, video.videoWidth, video.videoHeight)),
      duration: Number.isFinite(video.duration) ? video.duration : undefined
    }
  } finally {
    video.onloadeddata = video.onseeked = video.onerror = null
    video.pause()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

const idle: Worker[] = []
let release: ReturnType<typeof setTimeout>
async function image(file: File, signal: AbortSignal) {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return resize(file)
  const worker = idle.pop() ?? new Worker(new URL('../utils/thumbnail.worker.ts', import.meta.url), { type: 'module' })
  try {
    const result = await new Promise<Preview>((resolve, reject) => {
      worker.onmessage = e => (e.data ? resolve(e.data) : reject(new Error('Invalid image')))
      worker.onerror = () => reject(new Error('Worker failed'))
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      worker.postMessage(file)
    })
    worker.onmessage = worker.onerror = null
    idle.push(worker)
    clearTimeout(release)
    release = setTimeout(() => idle.splice(0).forEach(w => w.terminate()), 10000)
    return result
  } catch (error) {
    worker.terminate()
    throw error
  }
}

type Job = {
  key: string
  entry: FileSystemEntry
  kind: 'image' | 'video'
  priority: number
  controller: AbortController
  clients: Set<(preview?: Preview) => void>
  read: () => Promise<File>
}
const pending: Job[] = []
const jobs = new Map<string, Job>()
const active = { image: 0, video: 0 }
const limits = { image: 3, video: 1 }
const subscribed = new WeakSet<object>()
let clearing = false
const revision = ref(0)

function finish(job: Job, result?: Preview) {
  if (jobs.get(job.key) === job) jobs.delete(job.key)
  for (const resolve of job.clients) resolve(result)
  job.clients.clear()
}

function cancel(job: Job) {
  const index = pending.indexOf(job)
  if (index >= 0) pending.splice(index, 1)
  job.controller.abort()
  finish(job)
}

// A disconnected drive may never resolve getFile(). Release the queue slot
// even when a browser API cannot itself be aborted. Late results are discarded.
async function processJob(job: Job) {
  const signal = AbortSignal.any([job.controller.signal, AbortSignal.timeout(12000)])
  let abort: () => void
  const stopped = new Promise<undefined>((resolve) => {
    abort = () => resolve(undefined)
    signal.addEventListener('abort', abort, { once: true })
  })
  try {
    return await Promise.race([generate(job, signal), stopped])
  } finally {
    signal.removeEventListener('abort', abort!)
  }
}

async function generate(job: Job, signal: AbortSignal) {
  const cache = thumbnailCache()
  const hit = await cache.lookup(job.key).catch(() => undefined)
  signal.throwIfAborted()
  if (hit) return hit
  if (document.hidden || clearing) return
  const file = await job.read()
  signal.throwIfAborted()
  if (document.hidden || file.size !== job.entry.size || file.lastModified !== job.entry.lastModified) return
  const preview = await (job.kind === 'image' ? image : frame)(file, signal)
  signal.throwIfAborted()
  await cache.save(job.key, preview, signal).catch(() => {})
  signal.throwIfAborted()
  return preview
}

function pump() {
  if (document.hidden || clearing) return
  for (;;) {
    const index = pending.findIndex(j => active[j.kind] < limits[j.kind])
    if (index < 0) return
    const job = pending.splice(index, 1)[0]!
    active[job.kind]++
    void processJob(job)
      .then(
        result => finish(job, result),
        () => finish(job)
      )
      .finally(() => {
        active[job.kind]--
        pump()
      })
  }
}

function invalidate(change?: FileSystemChange) {
  for (const job of jobs.values()) if (!change || affectsFileRef(change, job.entry)) cancel(job)
  if (change && 'target' in change && change.kind !== 'create' && globalThis.indexedDB) {
    void thumbnailCache().invalidate(change).catch(console.error)
  }
}
onStorageClear((id) => {
  if (id === thumbnailId) {
    invalidate()
    revision.value++
  }
})
if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) pump()
  })

/** 表示要求を共通キューで制限する。Blob の URL は呼び出し元が解放する。 */
export function useThumbnail() {
  const fs = useFileSystemStore()
  if (!subscribed.has(fs)) {
    subscribed.add(fs)
    fs.subscribe(invalidate)
  }
  function request(entry: FileSystemEntry, signal: AbortSignal, priority = 0): Promise<Preview | undefined> {
    const kind = thumbnailKind(entry)
    if (!kind || signal.aborted || clearing) return Promise.resolve(undefined)
    const key = thumbnailKey(entry)
    return new Promise((resolve) => {
      let job = jobs.get(key)
      if (!job) {
        job = {
          entry,
          kind,
          key,
          priority,
          controller: new AbortController(),
          clients: new Set(),
          read: () => fs.readFileBlob(entry)
        }
        jobs.set(key, job)
        pending.push(job)
      }
      const current = job
      current.priority = Math.max(priority, current.priority)
      const complete = (preview?: Preview) => {
        signal.removeEventListener('abort', abort)
        resolve(preview)
      }
      function abort() {
        if (!current.clients.delete(complete)) return
        resolve(undefined)
        if (!current.clients.size) cancel(current)
      }
      current.clients.add(complete)
      signal.addEventListener('abort', abort, { once: true })
      pending.sort((a, b) => b.priority - a.priority)
      if (pending.length > 160) cancel(pending[pending.length - 1]!)
      pump()
    })
  }
  async function clear() {
    clearing = true
    invalidate()
    try {
      await thumbnailCache().clear()
    } finally {
      clearing = false
      pump()
    }
  }
  return {
    request,
    clear,
    revision: readonly(revision),
    limit: thumbnailLimit,
    setLimit: (bytes: number) => thumbnailCache().setLimit(bytes),
    usage: () => thumbnailCache().bytes(),
    stats: () => ({ ...active, waiting: pending.length })
  }
}

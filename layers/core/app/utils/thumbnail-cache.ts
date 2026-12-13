import { storageLock, storageArea } from '../composables/useAppStorage'
import type { FileSystemChange } from './filesystem-types'
import { affectsFileRef } from '../composables/useFileBrowser'
import type { Preview } from './thumbnail-image'

export const thumbnailId = '@system/thumbnails'
const cache = () => storageArea(thumbnailId, 'cache')
const settings = () => storageArea(thumbnailId, 'data')
export const defaultLimit = 256 * 1024 * 1024
export async function thumbnailLimit() {
  return (await settings().loadState<number>('limit')) ?? defaultLimit
}

export function thumbnailCache() {
  const storage = cache()
  async function lookup(key: string) {
    const item = await storage.blobRecord(key)
    if (!item) return
    if (Date.now() - item.accessed > 30000) void storage.touchBlob(key).catch(() => {})
    return { ...item.metadata, blob: item.file } as Preview
  }
  // Reconcile after a crash or a write failure. Mark dirty before changing files.
  async function trim(limit: number, incoming = 0, change?: FileSystemChange) {
    let size = await storage.loadState<number>('bytes')
    if (size === null || change || size + incoming > limit) {
      const rows = await storage.blobs()
      size = rows.reduce((n, item) => n + item.bytes, 0)
      const target = incoming && size + incoming > limit ? limit * 0.95 : limit
      await storage.deleteState('bytes')
      for (const row of rows.sort((a, b) => a.accessed - b.accessed)) {
        const [mountId, path] = JSON.parse(row.key)
        if (size + incoming > target || (change && affectsFileRef(change, { mountId, path }))) {
          await storage.deleteBlob(row.key)
          size -= row.bytes
        }
      }
      await storage.saveState('bytes', size)
    }
    return size
  }
  async function save(key: string, preview: Preview, signal: AbortSignal) {
    return storageLock(thumbnailId, async () => {
      signal.throwIfAborted()
      const limit = await thumbnailLimit()
      const { blob, ...metadata } = preview
      if (blob.size > limit || (await lookup(key))) return
      const size = await trim(limit, blob.size)
      signal.throwIfAborted()
      await storage.deleteState('bytes')
      await storage.writeStream(key, blob.stream(), signal, metadata)
      await storage.saveState('bytes', size + blob.size)
    })
  }
  return {
    lookup,
    save,
    bytes: async () =>
      (await storage.loadState<number>('bytes')) ?? (await storage.blobs()).reduce((n, item) => n + item.bytes, 0),
    clear: () => storageLock(thumbnailId, storage.clear),
    setLimit: (limit: number) =>
      storageLock(thumbnailId, async () => {
        if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('Invalid capacity')
        await trim(limit)
        await settings().saveState('limit', limit)
      }),
    invalidate: (change: FileSystemChange) => storageLock(thumbnailId, async () => trim(await thumbnailLimit(), 0, change))
  }
}

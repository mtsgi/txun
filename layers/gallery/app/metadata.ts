import { imageHeader } from '#layers/txunos-core/app/utils/thumbnail-image'
import { videoHeader } from '#layers/txunos-core/app/utils/thumbnail-video'
import { budget } from '#layers/txunos-core/app/utils/media-budget'
import type { Media } from './catalog'

const slots = budget(2)
export function capturePending(item: Media) {
  return !item.capture && !item.taken && /\.(jpe?g|png|webp|avif)$/i.test(item.name)
}
export function matchesMetadata(item: Media, resolution: number, capture: boolean, start: number, end: number) {
  const pending = (resolution > 0 && !item.width && !item.dimensionsFailed) || (capture && capturePending(item))
  if (pending && !item.missing && !item.unavailable) return 'pending'
  if ((resolution > 0 && item.dimensionsFailed) || (capture && item.capture === 'failed')) return 'failed'
  if (resolution > 0 && (!item.width || !item.height || item.width * item.height < resolution)) return 'excluded'
  const time = (capture && item.taken) || item.lastModified || 0
  return time < start || time > end ? 'excluded' : 'match'
}

// Read only the header. A video metadata probe shares the thumbnail video
// slot, never seeks and never starts playback.
export function inspectMedia(item: Media, read: () => Promise<File>, signal: AbortSignal, preview?: Partial<Media>) {
  return slots(1, signal, async (): Promise<Media> => {
    const next = { ...item, ...preview }
    if (next.width) next.dimensionsFailed = false
    const capture = capturePending(next)
    if (!capture && next.width) return next
    try {
      const file = await read()
      signal.throwIfAborted()
      if (file.size !== item.size || file.lastModified !== item.lastModified) return { ...item, unavailable: true }
      if (!next.width && !next.dimensionsFailed) {
        try {
          const info = item.type === 'video' ? await videoHeader(file, signal) : await imageHeader(file)
          Object.assign(next, info)
        } catch {
          next.dimensionsFailed = true
        }
      }
      signal.throwIfAborted()
      if (capture) {
        const exifr = await import('exifr')
        signal.throwIfAborted()
        const tags = await exifr.parse(file.slice(0, 262144), {
          pick: ['DateTimeOriginal', 'Orientation'], translateValues: false, gps: false
        })
        const date = Date.parse(tags?.DateTimeOriginal)
        if (Number.isFinite(date) && date > 0) next.taken = date
        next.orientation = tags?.Orientation
        next.capture = 'done'
      }
    } catch (error) {
      signal.throwIfAborted()
      if (['UNAVAILABLE', 'PERMISSION_DENIED', 'NO_MOUNT', 'NOT_FOUND'].includes((error as { code?: string }).code ?? ''))
        return { ...item, unavailable: true }
      if (!next.width) next.dimensionsFailed = true
      if (capture) next.capture = 'failed'
    }
    signal.throwIfAborted()
    return next
  })
}

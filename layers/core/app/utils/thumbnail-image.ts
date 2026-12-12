import { imageSize } from 'image-size'

export interface Preview {
  blob: Blob
  width: number
  height: number
  duration?: number
}

export async function encode(source: CanvasImageSource, width: number, height: number): Promise<Preview> {
  if (!width || !height) throw new Error('No frame')
  const ratio = Math.min(1, 256 / Math.max(width, height))
  const w = Math.max(1, Math.round(width * ratio))
  const h = Math.max(1, Math.round(height * ratio))
  const canvas = typeof OffscreenCanvas === 'function' && typeof document === 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const context = canvas.getContext('2d') as CanvasRenderingContext2D | null
  if (!context) throw new Error('Canvas unsupported')
  context.drawImage(source, 0, 0, w, h)
  const blob
    = 'convertToBlob' in canvas
      ? await canvas.convertToBlob({ type: 'image/webp', quality: 0.78 })
      : await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Encoding failed'))), 'image/webp', 0.78)
        )
  return { blob, width, height }
}

export async function imageHeader(file: Blob) {
  const { width, height, orientation } = imageSize(new Uint8Array(await file.slice(0, 262144).arrayBuffer()))
  if (!width || !height) throw new Error('Invalid dimensions')
  return orientation && orientation >= 5 ? { width: height, height: width } : { width, height }
}

const mib = 1024 * 1024
export const decodeLimit = 160 * mib
export function decodeCost(bytes: number, width: number, height: number, worker: boolean) {
  const pixels = width * height
  // Allow for a full RGBA surface plus decoder scratch even with resize hints.
  const cost = bytes + pixels * 6
  if (!Number.isSafeInteger(cost) || width <= 0 || height <= 0 || Math.max(width, height) > 16384
    || cost > decodeLimit || pixels > (worker ? 26000000 : 2000000) || bytes > (worker ? 32 : 4) * mib)
    throw new RangeError('Image exceeds decode budget')
  return worker ? cost : decodeLimit
}

export async function resize(file: File, width: number, height: number, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const ratio = Math.min(1, 256 / Math.max(width, height))
  const bitmap = await createImageBitmap(file, {
    resizeWidth: Math.max(1, Math.round(width * ratio)),
    resizeHeight: Math.max(1, Math.round(height * ratio)),
    resizeQuality: 'medium'
  })
  try {
    signal?.throwIfAborted()
    return await encode(bitmap, width, height)
  } finally {
    bitmap.close()
  }
}

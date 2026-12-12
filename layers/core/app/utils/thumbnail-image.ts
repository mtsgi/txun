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

export async function resize(file: File) {
  if (file.size > 64 * 1024 * 1024) throw new Error('File too large')
  const { width, height } = imageSize(new Uint8Array(await file.slice(0, 262144).arrayBuffer()))
  if (!width || !height || width * height > 50000000) throw new Error('Invalid dimensions')
  const bitmap = await createImageBitmap(file)
  try {
    return await encode(bitmap, bitmap.width, bitmap.height)
  } finally {
    bitmap.close()
  }
}

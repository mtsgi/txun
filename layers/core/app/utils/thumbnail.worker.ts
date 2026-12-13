import { resize } from './thumbnail-image'

self.onmessage = async ({ data }: MessageEvent<{ file: File, width: number, height: number }>) => {
  self.postMessage(await resize(data.file, data.width, data.height).catch(() => null))
}

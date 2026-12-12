import { resize } from './thumbnail-image'

self.onmessage = async (e: MessageEvent<File>) => {
  self.postMessage(await resize(e.data).catch(() => null))
}

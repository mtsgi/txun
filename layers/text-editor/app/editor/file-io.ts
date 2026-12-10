import { getFileVersion } from '#layers/txunos-core/app/utils/filesystem-version'
import { decodeText } from './encoding'
import type { Encoding } from './encoding'

export const largeFileBytes = 1024 * 1024
export const confirmFileBytes = 16 * 1024 * 1024
export const longLine = 100_000

export function useLimitedFeatures(size: number, maxLine: number): boolean {
  return size >= largeFileBytes || maxLine >= longLine
}

export async function editorFile(file: File, signal: AbortSignal, progress: (bytes: number) => void) {
  const reader = file.stream().getReader()
  const abort = () => {
    void reader.cancel().catch(() => {})
  }
  signal.addEventListener('abort', abort, { once: true })
  const bytes = new Uint8Array(file.size)
  try {
    let offset = 0
    while (true) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      bytes.set(value, offset)
      offset += value.length
      progress(offset)
    }
    signal.throwIfAborted()
    if (offset !== file.size) throw new Error('Incomplete file read')
  } finally {
    signal.removeEventListener('abort', abort)
    reader.releaseLock()
  }
  const version = await getFileVersion(new File([bytes], file.name, { lastModified: file.lastModified }), signal)
  return { version, decode: (encoding?: Encoding) => decodeText(bytes, encoding) }
}

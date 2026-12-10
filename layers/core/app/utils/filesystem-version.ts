import type { FileVersion } from './filesystem-types'

const BLOCK_SIZE = 1024 * 1024

/** Fingerprint a single captured file. Fixed-size blocks bound the memory needed for hashing. */
export async function getFileVersion(file: File, signal?: AbortSignal): Promise<FileVersion> {
  const hashes = new Uint8Array(Math.ceil(file.size / BLOCK_SIZE) * 32)
  for (let offset = 0; offset < file.size; offset += BLOCK_SIZE) {
    signal?.throwIfAborted()
    const content = await file.slice(offset, offset + BLOCK_SIZE).arrayBuffer()
    const hash = await crypto.subtle.digest('SHA-256', content)
    hashes.set(new Uint8Array(hash), offset / BLOCK_SIZE * 32)
  }
  const combined = await crypto.subtle.digest('SHA-256', hashes)
  signal?.throwIfAborted()
  const digest = Array.from(new Uint8Array(combined), byte => byte.toString(16).padStart(2, '0')).join('')
  return { size: file.size, lastModified: file.lastModified, digest }
}

export function sameFileVersion(first: FileVersion, second: FileVersion): boolean {
  return first.size === second.size && first.lastModified === second.lastModified && first.digest === second.digest
}

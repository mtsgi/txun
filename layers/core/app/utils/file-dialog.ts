import type { FileSystemEntry } from './filesystem-types'
import type { FileDialogFormat } from '../contracts/file-dialog'
import { isValidFsEntryName } from './filesystem-path'
import { fileExtension, intentKeys, normalizeIntentExtension, normalizeIntentMime } from './intent'

/** Intent と同じ拡張子・MIME キーで閲覧・確定時の形式を判定する。 */
export function matchesFileDialogFormat(entry: FileSystemEntry, format: FileDialogFormat | null): boolean {
  if (entry.kind === 'directory' || !format || format.allFiles) return true
  const keys = intentKeys('open', { kind: 'file', ref: entry, mime: entry.mime })
  return keys.some((key) => {
    if (key.format === 'filename') return format.filenames?.some(name => name.toLowerCase() === key.value)
    if (key.format === 'extension') return format.extensions?.some(ext => normalizeIntentExtension(ext) === key.value)
    return key.format === 'mime' && format.mimeTypes?.some(mime => normalizeIntentMime(mime) === key.value)
  })
}

/** 入力を保ちつつ、補完後の名前と明示拡張子の不一致を求める。 */
export function resolveFileSaveName(input: string, format: FileDialogFormat | null): { name: string, valid: boolean, mismatch: boolean } {
  const raw = input.trim()
  if (!isValidFsEntryName(raw)) return { name: raw, valid: false, mismatch: false }
  if (!format || format.allFiles) return { name: raw, valid: true, mismatch: false }
  if (format.filenames?.some(name => name.toLowerCase() === raw.toLowerCase())) return { name: raw, valid: true, mismatch: false }
  const defaultExtension = normalizeIntentExtension(format.defaultExtension ?? '')
  const extension = fileExtension(raw)
  const name = !extension && defaultExtension
    ? (raw.endsWith('.') ? raw : raw + '.') + defaultExtension
    : raw
  const allowed = [...format.extensions ?? [], defaultExtension].map(normalizeIntentExtension).filter(Boolean)
  return { name, valid: isValidFsEntryName(name), mismatch: !!extension && !!allowed.length && !allowed.includes(extension) }
}

import type { FileSystemChange, FileSystemEntry, FileRef } from '#layers/txunos-core/app/utils/filesystem-types'
import { fileRefKey } from '#layers/txunos-core/app/composables/useFileBrowser'
import { basenameFsPath } from '#layers/txunos-core/app/utils/filesystem-path'
import { useAppStorage, storageLock } from '#layers/txunos-core/app/composables/useAppStorage'
import { thumbnailKind } from '#layers/txunos-core/app/composables/useThumbnail'

export interface Media extends FileSystemEntry {
  key: string
  type: 'image' | 'video'
  width?: number
  height?: number
  duration?: number
  taken?: number
  orientation?: number
  missing?: boolean
  unavailable?: boolean
  dimensionsFailed?: boolean
  capture?: 'done' | 'failed'
}
export type Labels = { type?: Media['type'], favorite?: boolean, tags?: string[], albums?: string[] }
export interface Library {
  roots: FileRef[]
  albums: string[]
  labels: Record<string, Labels>
}
export function within(item: FileRef, root: FileRef) {
  return (
    item.mountId === root.mountId
    && (item.path === root.path || item.path.startsWith(root.path === '/' ? '/' : root.path + '/'))
  )
}
export function media(entry: FileSystemEntry): Media | undefined {
  const type = thumbnailKind(entry)
  return type ? { ...entry, type, key: fileRefKey(entry) } : undefined
}
// A label record's key already contains the complete normalized FileRef.
// Only the media kind needs to survive a rename to an unknown extension.
export function classified(key: string, labels: Labels): Media | undefined {
  if (!labels.favorite && !labels.tags?.length && !labels.albums?.length) return
  const [mountId, path] = JSON.parse(key)
  const entry = { mountId, path, name: basenameFsPath(path), kind: 'file' as const }
  const type = labels.type ?? thumbnailKind(entry)
  if (type) return { ...entry, type, key, unavailable: true }
}

export function relink(lib: Library, source: string, replacement: Media) {
  const old = lib.labels[source]
  if (!old || source === replacement.key) return
  const target = lib.labels[replacement.key]
  lib.labels[replacement.key] = {
    type: replacement.type,
    favorite: old.favorite || target?.favorite,
    tags: [...new Set([...(target?.tags ?? []), ...(old.tags ?? [])])],
    albums: [...new Set([...(target?.albums ?? []), ...(old.albums ?? [])])]
  }
  Reflect.deleteProperty(lib.labels, source)
}

export function references(lib: Library) {
  const refs = new Map<string, Media>()
  for (const [key, labels] of Object.entries(lib.labels)) {
    const item = classified(key, labels)
    if (item) refs.set(key, item)
  }
  return refs
}

export function unavailable(item: Media, error: unknown): Media {
  const missing = (error as { code?: string })?.code === 'NOT_FOUND'
  return { ...item, missing, unavailable: !missing }
}

export function follow(library: Library, change: FileSystemChange) {
  if (!('source' in change) && change.kind !== 'delete') return
  const source = 'source' in change ? change.source : change.target
  function destination(ref: FileRef) {
    return { mountId: changeTarget.mountId, path: changeTarget.path + ref.path.slice(source.path.length) }
  }
  const changeTarget = change.target
  for (const [key, labels] of Object.entries(library.labels)) {
    const [mountId, path] = JSON.parse(key)
    if (!within({ mountId, path }, source)) continue
    Reflect.deleteProperty(library.labels, key)
    if ('source' in change) library.labels[fileRefKey(destination({ mountId, path }))] = labels
  }
  if ('source' in change) library.roots = library.roots.map(r => (within(r, source) ? destination(r) : r))
}

const subscribers = new Set<() => void>()
export function listen(fn: () => void) {
  subscribers.add(fn)
  return () => subscribers.delete(fn)
}
const channel
  = typeof window !== 'undefined' && globalThis.BroadcastChannel ? new BroadcastChannel('txun:gallery') : undefined
function refresh() {
  for (const fn of subscribers) fn()
}
if (channel) channel.onmessage = refresh

export async function readLibrary(data: ReturnType<typeof useAppStorage>) {
  const lib = await data.loadState<Library>('library')
  if (!lib) return
  lib.labels = Object.fromEntries((await data.entries<Labels>('label:')).map(([k, v]) => [k.slice(6), v]))
  return lib
}

export function updateLibrary(defaults: Library | undefined, edit: (lib: Library) => void, data = useAppStorage('gallery')) {
  return storageLock('gallery:library', async () => {
    const lib = (await readLibrary(data)) ?? defaults
    if (!lib) return
    const original = new Map(Object.entries(lib.labels).map(([key, v]) => [key, JSON.stringify(v)]))
    edit(lib)
    for (const [key, label] of Object.entries(lib.labels)) {
      if (!label.favorite && !label.tags?.length && !label.albums?.length) Reflect.deleteProperty(lib.labels, key)
    }
    const changes = Array.from(new Set([...original.keys(), ...Object.keys(lib.labels)]))
      .filter(key => JSON.stringify(lib.labels[key]) !== original.get(key))
      .map(key => ({ key: 'label:' + key, value: lib.labels[key] }))
    await data.transaction([{ key: 'library', value: { roots: lib.roots, albums: lib.albums } }, ...changes])
    refresh()
    channel?.postMessage(null)
  })
}

export function moved(item: Media, change: FileSystemChange) {
  if (!('source' in change) || !within(item, change.source)) return
  const ref = { mountId: change.target.mountId, path: change.target.path + item.path.slice(change.source.path.length) }
  return media({ ...item, ...ref, name: basenameFsPath(ref.path) })
}

export function layout(items: Media[], columns: number, size: number, group: boolean) {
  const rows: { top: number, label: string, start: number, count: number }[] = []
  let height = 0,
    last = '',
    dayStart = Infinity,
    dayEnd = -Infinity,
    day = ''
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!
    const time = item.taken || item.lastModified
    if (group && time && (time < dayStart || time >= dayEnd)) {
      const d = new Date(time)
      day = d.toLocaleDateString()
      dayStart = d.setHours(0, 0, 0, 0)
      dayEnd = d.setDate(d.getDate() + 1)
    }
    const label = group ? (time && time >= dayStart && time < dayEnd ? day : '—') : ''
    let row = rows.at(-1)
    if (!row || label !== last || row.count === columns) {
      row = { top: height, label: label !== last ? label : '', start: i, count: 0 }
      rows.push(row)
      height += size + (row.label ? 34 : 0)
      last = label
    }
    row.count++
  }
  return { rows, height }
}

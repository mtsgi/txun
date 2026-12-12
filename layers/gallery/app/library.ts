import { capturePending, inspectMedia } from './metadata'
import { fileRefKey } from '#layers/txunos-core/app/composables/useFileBrowser'
import type { FileRef, FileSystemChange, FileSystemEntry } from '#layers/txunos-core/app/utils/filesystem-types'
import { references, unavailable, within, media, moved, listen, readLibrary, updateLibrary, type Library, type Media } from './catalog'

export function useLibrary(windowId: string) {
  const fs = useFileSystem()
  const desktop = useDesktopStore()
  const initial: Library = {
    roots: ['/Pictures', '/Videos'].map(path => ({ path, mountId: fs.defaultMountId })),
    albums: [],
    labels: {}
  }
  const library = shallowRef(initial)
  const direct = shallowRef<FileRef>()
  const roots = computed(() => (direct.value ? [direct.value] : library.value.roots))
  const error = ref('')
  const busy = ref(false)
  const visible = ref(!document.hidden)
  const active = computed(() => {
    const win = desktop.getWindowById(windowId)
    return visible.value && win && !win.isMinimized && win.virtualDesktopId === desktop.activeVirtualDesktopId
  })
  const index = shallowRef(new Map<string, Media>())
  const saved = computed(() => references(library.value))
  const items = computed(() => {
    const scope = roots.value
    const classified = saved.value
    const all = !direct.value && classified.size > 0
    const list = Array.from(index.value.values()).filter(item =>
      (scope.some(root => within(item, root)) && ((!item.missing && !item.unavailable) || classified.has(item.key))) || (all && classified.has(item.key)))
    for (const [key, item] of saved.value) {
      if (!index.value.has(key) && (!direct.value || within(item, direct.value))) list.push(item)
    }
    return list
  })
  let controller: AbortController | undefined
  let timer: ReturnType<typeof setTimeout>
  let paint: ReturnType<typeof setTimeout> | undefined
  let last = 0
  let disposed = false
  let cache = useAppStorage('gallery', 'cache')
  const data = useAppStorage('gallery')
  function report(e: unknown) {
    if (!disposed) error.value = String(e)
  }
  function publish() {
    paint ??= setTimeout(() => {
      paint = undefined
      triggerRef(index)
    }, 120)
  }
  async function reload() {
    library.value = (await readLibrary(data)) ?? initial
  }
  const initialCache = cache
  const ready = Promise.all([
    fs.restoreMounts(),
    reload(),
    cache.entries<Media>('media:').then((rows) => {
      if (disposed || initialCache !== cache) return
      for (const [, item] of rows) index.value.set(item.key, item)
      triggerRef(index)
    })
  ]).catch(report)
  function edit(fn: (lib: Library) => void) {
    if (disposed) return Promise.resolve(false)
    return updateLibrary(structuredClone(toRaw(initial)), fn, data).then(() => true).catch((e) => {
      report(e)
      return false
    })
  }
  function patch(updates: Media[], removed: string[] = []) {
    for (const key of removed) index.value.delete(key)
    for (const item of updates) index.value.set(item.key, item)
    if (!updates.length && !removed.length) return
    publish()
    return cache
      .transaction([
        ...removed.map(key => ({ key: 'media:' + key })),
        ...updates.map(value => ({ key: 'media:' + value.key, value }))
      ])
      .catch(report)
  }
  function stop() {
    clearTimeout(timer)
    controller?.abort()
    busy.value = false
  }
  function scan(targets = roots.value, delay = 0) {
    stop()
    if (!active.value) return
    const task = new AbortController()
    controller = task
    timer = setTimeout(
      () =>
        void explore(targets, task.signal)
          .catch((e) => {
            if (!task.signal.aborted) report(e)
          })
          .finally(() => {
            if (!task.signal.aborted) busy.value = false
          }),
      delay
    )
  }
  async function explore(targets: FileRef[], signal: AbortSignal) {
    await ready
    signal.throwIfAborted()
    busy.value = true
    error.value = ''
    last = Date.now()
    const previous = new Map(index.value)
    const visited = new Set<string>()
    const seen = new Set<string>()
    const queue = targets.filter(
      (target, i) => !targets.some((r, k) => k !== i && within(target, r) && (target.path !== r.path || k < i))
    )
    async function batch(entries: FileSystemEntry[]) {
      signal.throwIfAborted()
      const changes: Media[] = []
      for (const entry of entries) {
        if (entry.kind === 'directory') {
          queue.push(entry)
          continue
        }
        const item = media(entry)
        if (!item) continue
        seen.add(item.key)
        const old = index.value.get(item.key)
        if (!old || old.unavailable || old.missing || old.lastModified !== item.lastModified || old.size !== item.size) changes.push(item)
      }
      await patch(changes)
    }
    let complete = true
    for (let i = 0; i < queue.length; i++) {
      signal.throwIfAborted()
      const folder = queue[i]!
      if (visited.has(fileRefKey(folder))) continue
      visited.add(fileRefKey(folder))
      try {
        await fs.listDirectory(folder, { signal, batch })
      } catch (e) {
        signal.throwIfAborted()
        complete = false
        report(e)
      }
    }
    signal.throwIfAborted()
    // Only probe classified entries absent from enumeration. This also covers
    // moves outside the registered roots and incomplete/denied scans.
    const folder = direct.value
    const refs = Array.from(saved.value.values()).filter(r => !seen.has(r.key) && (!folder || within(r, folder)))
    for (let i = 0; i < refs.length; i += 4) {
      signal.throwIfAborted()
      const updates: Media[] = []
      await Promise.all(refs.slice(i, i + 4).map(async (ref) => {
        const old = index.value.get(ref.key)
        try {
          const item = media(await fs.stat(ref))
          if (item && (!old || old.unavailable || old.missing || old.size !== item.size || old.lastModified !== item.lastModified))
            updates.push(item)
        } catch (e) {
          const next = unavailable(ref, e)
          if (next.missing !== old?.missing || next.unavailable !== old?.unavailable) updates.push(next)
        }
      }))
      signal.throwIfAborted()
      await patch(updates.filter(item => saved.value.has(item.key)))
    }
    if (!complete) return
    const removed: string[] = []
    for (const item of previous.values()) {
      if (index.value.get(item.key) !== item) continue
      if (seen.has(item.key) || !targets.some(root => within(item, root))) continue
      if (!saved.value.has(item.key)) removed.push(item.key)
    }
    await patch([], removed)
  }
  async function change(event: FileSystemChange) {
    await ready
    if (disposed) return
    if ('mountId' in event) {
      if (roots.value.some(r => r.mountId === event.mountId) || Array.from(saved.value.values()).some(r => r.mountId === event.mountId)) scan(undefined, 200)
      return
    }
    const target = event.target
    if (event.kind === 'delete' || 'source' in event) {
      const old = 'source' in event ? event.source : target
      const affected = Array.from(index.value.values()).filter(item => within(item, old))
      await patch(
        affected.flatMap(item => moved(item, event) ?? []),
        affected.map(item => item.key)
      )
    }
    if (event.kind === 'delete' || !active.value || (!roots.value.some(root => within(target, root)) && !saved.value.has(fileRefKey(target)))) return
    const entry = await fs.stat(target)
    if (disposed || !active.value) return
    if (entry.kind === 'directory') {
      scan(undefined, 200)
      return
    }
    const item = media(entry)
    if (item) await patch([item])
  }
  async function metadata(item: Media, info: Partial<Media>) {
    const signal = controller?.signal
    if (!signal || signal.aborted || !active.value || (item.width && !capturePending(item)) || item !== index.value.get(item.key)) return
    try {
      const updated = await inspectMedia(item, () => fs.readFileBlob(item), signal, info)
      if (!signal.aborted && active.value && item === index.value.get(item.key)) await patch([updated])
    } catch (e) {
      if (!signal.aborted) report(e)
    }
  }
  async function analyze(batch: Media[], signal: AbortSignal) {
    const initial = cache
    for (let i = 0; i < batch.length; i += 32) {
      const results: Media[] = []
      const group = batch.slice(i, i + 32)
      let cursor = 0
      async function run() {
        while (cursor < group.length) {
          signal.throwIfAborted()
          const item = group[cursor++]!
          if (index.value.get(item.key) !== item) continue
          const result = await inspectMedia(item, () => fs.readFileBlob(item), signal)
          if (index.value.get(item.key) === item) results.push(result)
        }
      }
      await Promise.all([run(), run()])
      signal.throwIfAborted()
      if (initial !== cache || !active.value || disposed) return
      await patch(results.filter(item => group.includes(index.value.get(item.key)!)))
      await new Promise(resolve => setTimeout(resolve, 0))
    }
  }
  const detach = listen(() => void reload().catch(report))
  let notifications = Promise.resolve()
  const unsubscribe = fs.subscribe((event) => {
    notifications = notifications.then(() => change(event)).catch(report)
  })
  const reset = onStorageClear((id, area) => {
    if (id !== 'gallery' || area !== 'cache') return
    stop()
    cache = useAppStorage('gallery', 'cache')
    index.value = new Map()
    scan()
  })
  function focus() {
    if (active.value && Date.now() - last > 30000 && !busy.value) scan()
  }
  function visibility() {
    visible.value = !document.hidden
  }
  window.addEventListener('focus', focus)
  document.addEventListener('visibilitychange', visibility)
  watch([active, () => JSON.stringify(roots.value)], () => scan(undefined, 150), { immediate: true })
  watch(
    () => desktop.focusedWindowId,
    (id) => {
      if (id === windowId) focus()
    }
  )
  onScopeDispose(() => {
    disposed = true
    stop()
    clearTimeout(paint)
    detach()
    reset()
    unsubscribe()
    window.removeEventListener('focus', focus)
    document.removeEventListener('visibilitychange', visibility)
  })
  return { items, library, direct, active, ready, scan, busy, error, edit, metadata, analyze, fs, report }
}

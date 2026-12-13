import type { FileRef, FileSystemChange, FileSystemEntry } from '../utils/filesystem-types'
import { dirnameFsPath, normalizeFsPath } from '../utils/filesystem-path'
import { sameFileRef } from './useFileFavorites'

/** Files のタブまたはダイアログが保持する閲覧位置と移動履歴。 */
export interface FileBrowserLocation {
  current: FileRef
  backStack: FileRef[]
  forwardStack: FileRef[]
  searchQuery: string
  recursiveSearch: boolean
}

/** 一覧の表示方法。 */
export type FileBrowserLayout = 'grid' | 'list'

/** 一覧の並び替え方法。 */
export type FileBrowserSort = 'name' | 'name-desc' | 'size' | 'modified'

/** 表示・選択状態のキーとなる正規化済み参照。 */
export function fileRefKey(ref: FileRef): string {
  return JSON.stringify([ref.mountId, normalizeFsPath(ref.path)])
}

/** 変更通知が、参照そのものまたはその祖先に及ぶか判定する。 */
export function affectsFileRef(change: FileSystemChange, ref: FileRef): boolean {
  if ('mountId' in change) return ref.mountId === change.mountId && change.kind !== 'mount-rename'
  return changeRefs(change).some(item => isWithin(ref, item))
}

function changeRefs(change: Exclude<FileSystemChange, { mountId: string }>): FileRef[] {
  return 'source' in change ? [change.source, change.target] : [change.target]
}

function isWithin(target: FileRef, base: FileRef): boolean {
  return target.mountId === base.mountId
    && (target.path === base.path || target.path.startsWith(base.path === '/' ? '/' : base.path + '/'))
}

function affectsFolder(change: FileSystemChange, target: FileRef, recursive = false): boolean {
  if ('mountId' in change) return target.mountId === change.mountId && change.kind !== 'mount-rename'
  return changeRefs(change).some(ref => isWithin(target, ref)
    || (ref.mountId === target.mountId && (dirnameFsPath(ref.path) === target.path || (recursive && isWithin(ref, target)))))
}

/** 一覧の取得・検索・移動履歴・展開済みツリーを閲覧画面ごとに管理する。 */
export function useFileBrowser(location: () => FileBrowserLocation | undefined, onNavigate?: () => void) {
  const fs = useFileSystem()
  const current = computed(() => location()?.current)
  const activeMount = computed(() => fs.mounts.value.find(mount => mount.id === current.value?.mountId))
  const entries = shallowRef<FileSystemEntry[]>([])
  const searchResults = shallowRef<FileSystemEntry[]>([])
  const isLoading = ref(false)
  const isSearching = ref(false)
  const error = shallowRef<unknown>()
  const sort = ref<FileBrowserSort>('name')
  const expanded = shallowReactive(new Map<string, FileRef>())
  const treeChildren = shallowReactive(new Map<string, FileSystemEntry[]>())
  const treeErrors = shallowReactive(new Map<string, unknown>())
  const treeVersions = new Map<string, symbol>()
  let listing: AbortController | undefined
  let searching: AbortController | undefined
  let listVersion = 0
  let searchVersion = 0

  const displayedEntries = computed(() => {
    const query = location()?.searchQuery.toLowerCase()
    const list = !query
      ? entries.value
      : location()?.recursiveSearch
        ? searchResults.value
        : entries.value.filter(entry => entry.name.toLowerCase().includes(query))
    return list.toSorted((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1
      const nameOrder = a.name.localeCompare(b.name)
      switch (sort.value) {
        case 'name-desc': return -nameOrder
        case 'size': return (b.size ?? 0) - (a.size ?? 0) || nameOrder
        case 'modified': return (b.lastModified ?? 0) - (a.lastModified ?? 0) || nameOrder
        default: return nameOrder
      }
    })
  })

  async function loadEntries(clear = true): Promise<void> {
    listing?.abort()
    listing = new AbortController()
    const version = ++listVersion
    const target = current.value
    error.value = undefined
    if (clear) entries.value = []
    isLoading.value = clear && !!target && !!activeMount.value?.available
    if (!target || !activeMount.value?.available) {
      entries.value = []
      return
    }
    try {
      const result = await fs.listDirectory(target, { signal: listing.signal })
      if (version === listVersion) entries.value = result
    } catch (failure) {
      if (version === listVersion) {
        entries.value = []
        error.value = failure
      }
    } finally {
      if (version === listVersion) isLoading.value = false
    }
  }

  async function performSearch(): Promise<void> {
    searching?.abort()
    searching = new AbortController()
    const { signal } = searching
    const version = ++searchVersion
    const view = location()
    const query = view?.searchQuery.toLowerCase()
    searchResults.value = []
    isSearching.value = !!view?.recursiveSearch && !!query && !!activeMount.value?.available
    if (!view || !query || !isSearching.value) return
    const results: FileSystemEntry[] = []
    async function visit(target: FileRef, depth: number): Promise<void> {
      if (depth > 5 || version !== searchVersion) return
      const children = await fs.listDirectory(target, { signal }).catch(() => [])
      if (version !== searchVersion) return
      for (const entry of children) {
        if (entry.name.toLowerCase().includes(query!)) results.push(entry)
        if (entry.kind === 'directory') await visit(entry, depth + 1)
      }
    }
    try {
      await visit(view.current, 1)
      if (version === searchVersion) searchResults.value = results
    } finally {
      if (version === searchVersion) isSearching.value = false
    }
  }

  /** 現在の一覧と再帰検索を更新する。 */
  function refresh(clear = true): void {
    void loadEntries(clear)
    void performSearch()
  }

  function show(view: FileBrowserLocation, target: FileRef): void {
    view.current = { mountId: target.mountId, path: target.path }
    view.searchQuery = ''
    onNavigate?.()
  }

  /** 指定フォルダへ移動して移動履歴に追加する。 */
  function navigate(target: FileRef): void {
    const view = location()
    if (!view) return
    const ref = { mountId: target.mountId, path: normalizeFsPath(target.path) }
    if (sameFileRef(view.current, ref)) return
    view.backStack.push(view.current)
    view.forwardStack = []
    show(view, ref)
  }

  /** 直前のフォルダへ戻る。 */
  function back(): void {
    const view = location()
    const target = view?.backStack.pop()
    if (!view || !target) return
    view.forwardStack.push(view.current)
    show(view, target)
  }

  /** 戻る操作の前のフォルダへ進む。 */
  function forward(): void {
    const view = location()
    const target = view?.forwardStack.pop()
    if (!view || !target) return
    view.backStack.push(view.current)
    show(view, target)
  }

  /** 現在のフォルダの親へ移動する。 */
  function up(): void {
    const target = current.value
    if (target) navigate({ ...target, path: dirnameFsPath(target.path) })
  }

  async function loadTree(target: FileRef): Promise<void> {
    const key = fileRefKey(target)
    const version = Symbol()
    treeVersions.set(key, version)
    treeErrors.delete(key)
    try {
      const children = await fs.listDirectory(target)
      if (treeVersions.get(key) === version) treeChildren.set(key, children.filter(entry => entry.kind === 'directory'))
    } catch (failure) {
      if (treeVersions.get(key) === version) {
        treeChildren.delete(key)
        treeErrors.set(key, failure)
      }
    }
  }

  /** ツリー項目を開閉し、開くときにだけ子フォルダを取得する。 */
  function toggleTree(target: FileRef): void {
    const key = fileRefKey(target)
    if (expanded.delete(key)) {
      treeVersions.delete(key)
    } else {
      expanded.set(key, target)
      void loadTree(target)
    }
  }

  /** 指定ドライブの展開済みツリーを表示順で返す。 */
  function treeRows(mountId: string): { entry: FileSystemEntry, depth: number }[] {
    const rows: { entry: FileSystemEntry, depth: number }[] = []
    function walk(target: FileRef, depth: number): void {
      const key = fileRefKey(target)
      if (!expanded.has(key)) return
      for (const entry of treeChildren.get(key) ?? []) {
        rows.push({ entry, depth })
        walk(entry, depth + 1)
      }
    }
    walk({ mountId, path: '/' }, 1)
    return rows
  }

  let refreshTimer: ReturnType<typeof setTimeout> | undefined
  const changedTrees = new Map<string, FileRef>()
  let needsRefresh = false
  const unsubscribe = fs.subscribe((change) => {
    if (current.value && affectsFolder(change, current.value, !!location()?.recursiveSearch && !!location()?.searchQuery)) {
      listing?.abort()
      searching?.abort()
      ++listVersion
      ++searchVersion
      needsRefresh = true
    }
    for (const [key, ref] of expanded) {
      if (affectsFolder(change, ref)) {
        treeVersions.delete(key)
        changedTrees.set(key, ref)
      }
    }
    if (refreshTimer || (!needsRefresh && !changedTrees.size)) return
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined
      if (needsRefresh) refresh(false)
      needsRefresh = false
      for (const [key, ref] of changedTrees) {
        if (expanded.has(key)) void loadTree(ref)
      }
      changedTrees.clear()
    }, 40)
  })

  watch([location, current, () => activeMount.value?.available], () => {
    void loadEntries()
  }, { immediate: true, flush: 'sync' })
  watch([location, current, () => activeMount.value?.available, () => location()?.searchQuery, () => location()?.recursiveSearch],
    () => void performSearch())

  onScopeDispose(() => {
    unsubscribe()
    listing?.abort()
    searching?.abort()
    clearTimeout(refreshTimer)
    ++listVersion
    ++searchVersion
    treeVersions.clear()
  })

  return {
    current, activeMount, entries, displayedEntries, isLoading, isSearching, error, sort, expanded, treeErrors,
    navigate, back, forward, up, refresh, toggleTree, treeRows
  }
}

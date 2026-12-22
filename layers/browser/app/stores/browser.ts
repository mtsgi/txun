import { defineStore } from 'pinia'
import { ref, shallowRef, onScopeDispose } from 'vue'
import { useAppStorage, onStorageClear } from '#layers/txunos-core/app/composables/useAppStorage'
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'
import type { AppExtraStorageScope, AppMeta, AppPermissionSummary } from '#layers/txunos-core/app/stores/desktop'
import { useFileSystemStore } from '#layers/txunos-core/app/stores/filesystem'
import { DEFAULT_MOUNT_ID } from '#layers/txunos-core/app/utils/filesystem-storage'
import { basenameFsPath, dirnameFsPath, joinFsPath, normalizeFsPath } from '#layers/txunos-core/app/utils/filesystem-path'
import { mapFileSystemError } from '#layers/txunos-core/app/utils/filesystem-types'
import type { FileRef, FileSystemChange } from '#layers/txunos-core/app/utils/filesystem-types'
import { registerStorageStopHook, resetStorageScope } from '#layers/txunos-core/app/utils/app-reset'
import { resetting } from '#layers/txunos-core/app/utils/reset-gate'
import type {
  Bookmark,
  BrowserSettings,
  BrowserTab,
  BrowserTabHistoryEntry,
  BrowsingHistoryEntry,
  DownloadRecord,
  PersistedBrowserSession,
  PersistedBrowserTab
} from '../types/browser'
import type { VirtualSiteMode } from '../types/runtime'
import type {
  DevToolsConsoleEntry,
  DevToolsNetworkEntry,
  LocalProject,
  SiteId,
  SiteKind,
  SitePermissions,
  WebAppRecord
} from '../types/site'
import {
  defaultScopeForSite,
  formatSiteLabel,
  formatVirtualLocalUrl,
  makeExternalSiteId,
  makeLocalSiteId,
  normalizeHttpOrigin,
  parseSiteId,
  parseVirtualLocalUrl,
  siteStorageKey
} from '../utils/address'
import { isPathWithinRoot, numberedDownloadFilename, sanitizeDownloadFilename } from '../utils/path-security'
import { isHtmlPath } from '../utils/mime'
import { normalizeWebAppScope, validateIconDataUrl, validateThemeColor } from '../utils/manifest'
import { MAX_DEVTOOLS_ENTRIES } from '../runtime/sandbox-bridge'
import { VirtualSiteServer } from '../runtime/virtual-server'

const BOOKMARKS_KEY = 'bookmarks'
const SETTINGS_KEY = 'settings'
const HISTORY_KEY = 'history'
const PERMISSIONS_KEY = 'site-permissions'
const PROJECTS_KEY = 'local-projects'
const WEBAPPS_KEY = 'web-apps'
const KNOWN_SITES_KEY = 'known-storage-sites'
const SESSION_KEY = 'session'

const MAX_HISTORY_ENTRIES = 1000
const MAX_CLOSED_TABS = 30
const LIVE_RELOAD_DEBOUNCE_MS = 250

export const DEFAULT_BROWSER_SETTINGS: BrowserSettings = {
  homeUrl: 'https://example.com',
  homeMode: 'integrated',
  searchEngine: 'duckduckgo',
  customSearchUrl: '',
  restoreSession: true,
  autoSuspendMinutes: 0,
  defaultDownloadDir: { mountId: DEFAULT_MOUNT_ID, path: '/Downloads' },
  preferSingleHtmlFallback: false
}

export interface KnownSiteStorageEntry {
  siteId: SiteId
  label: string
  updatedAt: number
}

export interface WindowTabBucket {
  activeTabId: string
  tabs: BrowserTab[]
}

export interface ActiveSiteRuntimeHandle {
  id: string
  siteId: SiteId
  kind: 'browser-tab' | 'web-app'
  windowId: string
  stop: () => Promise<boolean>
}

export function createDefaultSitePermissions(siteId: SiteId, kind: SiteKind): SitePermissions {
  return {
    siteId,
    kind,
    javascript: true,
    localFetch: kind === 'local',
    allowedOrigins: [],
    camera: 'block',
    microphone: 'block',
    updatedAt: Date.now()
  }
}

export function createHomeTab(): BrowserTab {
  return {
    id: `tab-${crypto.randomUUID()}`,
    kind: 'home',
    url: '',
    inputUrl: '',
    title: '',
    pinned: false,
    isLoading: false,
    suspended: false,
    lazy: false,
    hasUserActivity: false,
    lastActiveAt: Date.now(),
    history: [{ kind: 'home', url: '', title: '' }],
    historyIndex: 0,
    revision: 0
  }
}

export function createWebTab(url: string, title?: string): BrowserTab {
  const displayTitle = title || (() => {
    try {
      return new URL(url).hostname || url
    } catch {
      return url
    }
  })()
  return {
    id: `tab-${crypto.randomUUID()}`,
    kind: 'web',
    url,
    inputUrl: url,
    title: displayTitle,
    pinned: false,
    isLoading: true,
    suspended: false,
    lazy: false,
    hasUserActivity: false,
    lastActiveAt: Date.now(),
    history: [{ kind: 'web', url, title: displayTitle }],
    historyIndex: 0,
    revision: 0
  }
}

export function normalizeLocalEntryPage(raw?: string): string {
  const stripped = (raw ?? '').split('#', 1)[0]?.split('?', 1)[0]?.trim() ?? ''
  if (!stripped || stripped === '/') return '/index.html'
  return stripped.startsWith('/') ? stripped : `/${stripped}`
}

export function createLocalTab(options: {
  rootRef: FileRef
  pagePath?: string
  entryPage?: string
  query?: string
  hash?: string
  mode?: VirtualSiteMode
  liveReload?: boolean
  title?: string
}): BrowserTab {
  const rootRef: FileRef = { mountId: options.rootRef.mountId, path: normalizeFsPath(options.rootRef.path) }
  const pagePath = options.pagePath ? (options.pagePath.startsWith('/') ? options.pagePath : `/${options.pagePath}`) : '/index.html'
  const entryPage = options.entryPage
    ? normalizeLocalEntryPage(options.entryPage)
    : (isHtmlPath(pagePath) ? pagePath : '/index.html')
  const query = options.query ?? ''
  const hash = options.hash ?? ''
  const mode = options.mode ?? 'static'
  const url = formatVirtualLocalUrl(rootRef, pagePath, query, hash)
  const title = options.title || basenameFsPath(pagePath) || basenameFsPath(rootRef.path) || rootRef.mountId
  return {
    id: `tab-${crypto.randomUUID()}`,
    kind: 'local',
    url,
    inputUrl: url,
    title,
    pinned: false,
    isLoading: true,
    suspended: false,
    lazy: false,
    hasUserActivity: false,
    lastActiveAt: Date.now(),
    history: [{
      kind: 'local',
      url,
      title,
      localRoot: rootRef,
      localPage: pagePath,
      localEntryPage: entryPage,
      localQuery: query,
      localHash: hash,
      localMode: mode
    }],
    historyIndex: 0,
    localRoot: rootRef,
    localPage: pagePath,
    localEntryPage: entryPage,
    localQuery: query,
    localHash: hash,
    localMode: mode,
    liveReload: options.liveReload ?? true,
    pendingReload: false,
    revision: 0
  }
}

function toPersistedTab(tab: BrowserTab): PersistedBrowserTab {
  return {
    id: tab.id,
    kind: tab.kind,
    url: tab.url,
    title: tab.title,
    pinned: tab.pinned,
    history: tab.history.slice(-50).map(item => ({
      ...item,
      localRoot: item.localRoot ? { ...item.localRoot } : undefined,
      localEntryPage: item.localEntryPage
    })),
    historyIndex: Math.min(tab.historyIndex, Math.max(0, Math.min(tab.history.length, 50) - 1)),
    localRoot: tab.localRoot ? { ...tab.localRoot } : undefined,
    localPage: tab.localPage,
    localEntryPage: tab.localEntryPage,
    localQuery: tab.localQuery,
    localHash: tab.localHash,
    localMode: tab.localMode,
    liveReload: tab.liveReload
  }
}

function fromPersistedTab(raw: PersistedBrowserTab, isActive: boolean): BrowserTab {
  const defaultEntry = raw.kind === 'local'
    ? (raw.localEntryPage
        ? normalizeLocalEntryPage(raw.localEntryPage)
        : (raw.localPage && isHtmlPath(raw.localPage) ? raw.localPage : '/index.html'))
    : undefined
  const history: BrowserTabHistoryEntry[] = Array.isArray(raw.history) && raw.history.length
    ? raw.history.map(item => ({
        ...item,
        localRoot: item.localRoot ? { ...item.localRoot } : undefined,
        localEntryPage: item.kind === 'local'
          ? (item.localEntryPage
              ? normalizeLocalEntryPage(item.localEntryPage)
              : defaultEntry)
          : undefined
      }))
    : [{
        kind: raw.kind,
        url: raw.url,
        title: raw.title,
        localRoot: raw.localRoot ? { ...raw.localRoot } : undefined,
        localPage: raw.localPage,
        localEntryPage: defaultEntry,
        localQuery: raw.localQuery,
        localHash: raw.localHash,
        localMode: raw.localMode
      }]
  return {
    id: raw.id || `tab-${crypto.randomUUID()}`,
    kind: raw.kind,
    url: raw.url,
    inputUrl: raw.url,
    title: raw.title,
    pinned: Boolean(raw.pinned),
    isLoading: isActive && raw.kind !== 'home',
    suspended: false,
    lazy: !isActive && raw.kind !== 'home',
    hasUserActivity: false,
    lastActiveAt: Date.now(),
    history,
    historyIndex: Math.max(0, Math.min(raw.historyIndex ?? history.length - 1, history.length - 1)),
    localRoot: raw.localRoot ? { ...raw.localRoot } : undefined,
    localPage: raw.localPage,
    localEntryPage: defaultEntry,
    localQuery: raw.localQuery,
    localHash: raw.localHash,
    localMode: raw.localMode,
    liveReload: raw.liveReload,
    pendingReload: false,
    revision: 0
  }
}

export const useBrowserStore = defineStore('browser', () => {
  const desktop = useDesktopStore()
  const fs = useFileSystemStore()

  const isInitialized = ref(false)
  const bookmarks = ref<Bookmark[]>([])
  const settings = ref<BrowserSettings>({ ...DEFAULT_BROWSER_SETTINGS, defaultDownloadDir: { ...DEFAULT_BROWSER_SETTINGS.defaultDownloadDir } })
  const history = ref<BrowsingHistoryEntry[]>([])
  const sitePermissions = ref<Record<SiteId, SitePermissions>>({})
  const permissionGenerations = ref<Record<SiteId, number>>({})
  const projects = ref<LocalProject[]>([])
  const webApps = ref<WebAppRecord[]>([])
  const knownStorageSites = ref<Record<SiteId, KnownSiteStorageEntry>>({})
  const savedSession = shallowRef<PersistedBrowserSession | null>(null)
  const closedTabs = ref<PersistedBrowserTab[]>([])
  const downloads = ref<DownloadRecord[]>([])

  // 複数ウィンドウのタブ状態レジストリ
  const windowBuckets = ref<Record<string, WindowTabBucket>>({})

  // DevTools ログ（タブごとにリングバッファ上限 500 件）
  const devToolsConsole = ref<Record<string, DevToolsConsoleEntry[]>>({})
  const devToolsNetwork = ref<Record<string, DevToolsNetworkEntry[]>>({})

  // アクティブなダウンロード AbortController・保存先予約・サイト実行ハンドル
  const downloadControllers = new Map<string, AbortController>()
  const reservedDownloadPaths = new Set<string>()
  const activeRuntimes = new Map<string, ActiveSiteRuntimeHandle>()
  const liveReloadTimers = new Map<string, ReturnType<typeof setTimeout>>()

  // 仮想 HTTP 配信エンジン（全 Browser / Web App ウィンドウで共有）
  const virtualServer = new VirtualSiteServer({
    stat: ref => fs.stat(ref),
    readFileBlob: ref => fs.readFileBlob(ref)
  })

  let initPromise: Promise<void> | undefined
  let sessionSaveTimer: ReturnType<typeof setTimeout> | undefined
  let suspendInterval: ReturnType<typeof setInterval> | undefined

  const syncChannel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel('txun:browser-sync')
    : undefined

  function broadcastSync(kind: 'state' | 'permissions', siteId?: SiteId): void {
    try {
      syncChannel?.postMessage({ kind, siteId })
    } catch {
      // ignore
    }
  }

  function storage() {
    return useAppStorage('browser', 'data')
  }

  function isSiteResetting(siteId: SiteId): boolean {
    return resetting('browser') || resetting(siteStorageKey(siteId))
  }

  function getPermissionGeneration(siteId: SiteId): number {
    return permissionGenerations.value[siteId] ?? 1
  }

  function bumpPermissionGeneration(siteId: SiteId): number {
    const next = getPermissionGeneration(siteId) + 1
    permissionGenerations.value = { ...permissionGenerations.value, [siteId]: next }
    virtualServer.updateSessionGeneration(siteId, next)
    return next
  }

  function getPermissions(siteId: SiteId, kind?: SiteKind): SitePermissions {
    const existing = sitePermissions.value[siteId]
    if (existing) return existing
    const inferredKind: SiteKind = kind ?? (siteId.startsWith('local:') ? 'local' : 'external')
    return createDefaultSitePermissions(siteId, inferredKind)
  }

  /** UI 向け 4 状態（許可 / ブロック / 制約により利用不可 / ホスト側の許可が必要）サマリーを生成する。 */
  function getPermissionSummaries(siteId: SiteId): AppPermissionSummary[] {
    const parsed = parseSiteId(siteId)
    const kind: SiteKind = parsed?.kind ?? (siteId.startsWith('local:') ? 'local' : 'external')
    const perm = getPermissions(siteId, kind)
    const items: AppPermissionSummary[] = []

    if (kind === 'local') {
      items.push({
        key: 'javascript',
        label: { ja: 'JavaScript 実行', en: 'JavaScript execution' },
        status: perm.javascript ? 'allowed' : 'blocked'
      })
      items.push({
        key: 'localFetch',
        label: { ja: 'ルート内リソース取得', en: 'In-root resource fetch' },
        status: perm.localFetch ? 'allowed' : 'blocked'
      })
      items.push({
        key: 'externalOrigins',
        label: { ja: '外部通信許可リスト', en: 'External network allowlist' },
        status: perm.allowedOrigins.length > 0 ? 'allowed' : 'blocked',
        detail: perm.allowedOrigins.length > 0
          ? { ja: perm.allowedOrigins.join(', '), en: perm.allowedOrigins.join(', ') }
          : { ja: 'すべての外部通信をブロック中', en: 'All external origins blocked' }
      })
      items.push({
        key: 'camera',
        label: { ja: 'カメラ', en: 'Camera' },
        status: 'unavailable',
        detail: {
          ja: 'opaque origin 隔離のためブラウザ仕様により利用不可',
          en: 'Unavailable in opaque-origin sandbox (browser SecurityError)'
        }
      })
      items.push({
        key: 'microphone',
        label: { ja: 'マイク', en: 'Microphone' },
        status: 'unavailable',
        detail: {
          ja: 'opaque origin 隔離のためブラウザ仕様により利用不可',
          en: 'Unavailable in opaque-origin sandbox (browser SecurityError)'
        }
      })
      if (parsed?.kind === 'local') {
        const mount = fs.mounts.find(m => m.id === parsed.mountId)
        if (mount?.kind === 'external') {
          items.push({
            key: 'externalMount',
            label: { ja: '外部ドライブ権限', en: 'External drive permission' },
            status: mount.available ? 'allowed' : 'host-required',
            detail: mount.available
              ? { ja: mount.name, en: mount.name }
              : { ja: 'ホストブラウザで再許可が必要です', en: 'Re-authorization required in host browser' }
          })
        }
      }
    } else {
      items.push({
        key: 'sandbox',
        label: { ja: 'iframe サンドボックス', en: 'iframe sandbox' },
        status: 'allowed',
        detail: {
          ja: 'allow-same-origin・ポップアップ無効（同一オリジン保護）',
          en: 'allow-same-origin & popups disabled (host origin isolated)'
        }
      })
      items.push({
        key: 'camera',
        label: { ja: 'カメラ', en: 'Camera' },
        status: perm.camera === 'allow' ? 'host-required' : 'blocked',
        detail: perm.camera === 'allow'
          ? { ja: 'ホストブラウザ側の許可および非 opaque 制約に依存します', en: 'Subject to host browser permission and sandbox origin policy' }
          : undefined
      })
      items.push({
        key: 'microphone',
        label: { ja: 'マイク', en: 'Microphone' },
        status: perm.microphone === 'allow' ? 'host-required' : 'blocked',
        detail: perm.microphone === 'allow'
          ? { ja: 'ホストブラウザ側の許可および非 opaque 制約に依存します', en: 'Subject to host browser permission and sandbox origin policy' }
          : undefined
      })
      items.push({
        key: 'externalStorage',
        label: { ja: 'Cookie / 外部ストレージ', en: 'Cookies / external storage' },
        status: 'unavailable',
        detail: {
          ja: 'TxunOS から管理不可（opaque sandbox により遮断）',
          en: 'Not manageable from TxunOS (blocked by opaque sandbox)'
        }
      })
    }

    return items
  }

  async function initialize(force = false): Promise<void> {
    if (isInitialized.value && !force) return
    if (initPromise && !force) return initPromise
    initPromise = (async () => {
      try {
        const area = storage()
        const [
          savedBookmarks,
          savedSettings,
          savedHistory,
          savedPerms,
          savedProjects,
          savedWebApps,
          savedKnownSites,
          session
        ] = await Promise.all([
          area.loadState<Bookmark[]>(BOOKMARKS_KEY),
          area.loadState<Partial<BrowserSettings>>(SETTINGS_KEY),
          area.loadState<BrowsingHistoryEntry[]>(HISTORY_KEY),
          area.loadState<Record<SiteId, SitePermissions>>(PERMISSIONS_KEY),
          area.loadState<LocalProject[]>(PROJECTS_KEY),
          area.loadState<WebAppRecord[]>(WEBAPPS_KEY),
          area.loadState<Record<SiteId, KnownSiteStorageEntry>>(KNOWN_SITES_KEY),
          area.loadState<PersistedBrowserSession>(SESSION_KEY)
        ])

        if (Array.isArray(savedBookmarks)) bookmarks.value = savedBookmarks
        if (savedSettings && typeof savedSettings === 'object') {
          settings.value = {
            ...DEFAULT_BROWSER_SETTINGS,
            ...savedSettings,
            defaultDownloadDir: savedSettings.defaultDownloadDir?.mountId
              ? { mountId: savedSettings.defaultDownloadDir.mountId, path: normalizeFsPath(savedSettings.defaultDownloadDir.path || '/Downloads') }
              : { ...DEFAULT_BROWSER_SETTINGS.defaultDownloadDir }
          }
        }
        if (Array.isArray(savedHistory)) history.value = savedHistory.slice(0, MAX_HISTORY_ENTRIES)
        if (savedPerms && typeof savedPerms === 'object') sitePermissions.value = savedPerms
        if (Array.isArray(savedProjects)) projects.value = savedProjects
        if (Array.isArray(savedWebApps)) webApps.value = savedWebApps
        if (savedKnownSites && typeof savedKnownSites === 'object') knownStorageSites.value = savedKnownSites
        savedSession.value = session
      } catch {
        // IndexedDB 非対応テスト環境ではデフォルト状態で続行
      } finally {
        isInitialized.value = true
        initPromise = undefined
        syncDynamicApps()
        attachBrowserStorageDescriptor()
      }
    })()
    return initPromise
  }

  // ---- ブックマーク ----
  async function addBookmark(entry: Bookmark): Promise<void> {
    const exists = bookmarks.value.some(b => b.url === entry.url)
    if (exists) return
    bookmarks.value = [...bookmarks.value, { ...entry, addedAt: entry.addedAt ?? Date.now() }]
    await storage().saveState(BOOKMARKS_KEY, bookmarks.value).catch(() => {})
    broadcastSync('state')
  }

  async function removeBookmark(url: string): Promise<void> {
    const next = bookmarks.value.filter(b => b.url !== url)
    if (next.length === bookmarks.value.length) return
    bookmarks.value = next
    await storage().saveState(BOOKMARKS_KEY, bookmarks.value).catch(() => {})
    broadcastSync('state')
  }

  async function toggleBookmark(entry: Bookmark): Promise<boolean> {
    if (bookmarks.value.some(b => b.url === entry.url)) {
      await removeBookmark(entry.url)
      return false
    }
    await addBookmark(entry)
    return true
  }

  // ---- 設定 ----
  async function updateSettings(patch: Partial<BrowserSettings>): Promise<void> {
    settings.value = {
      ...settings.value,
      ...patch,
      defaultDownloadDir: patch.defaultDownloadDir
        ? { mountId: patch.defaultDownloadDir.mountId, path: normalizeFsPath(patch.defaultDownloadDir.path) }
        : settings.value.defaultDownloadDir
    }
    await storage().saveState(SETTINGS_KEY, settings.value).catch(() => {})
    broadcastSync('state')
  }

  // ---- 閲覧履歴（独立 Web アプリからは記録しない） ----
  async function recordHistory(entry: Omit<BrowsingHistoryEntry, 'id' | 'visitedAt'>): Promise<void> {
    if (!entry.url) return
    const next: BrowsingHistoryEntry = {
      id: `hist-${crypto.randomUUID()}`,
      ...entry,
      visitedAt: Date.now()
    }
    // 直近の重複エントリを整理して最新を先頭へ
    const deduped = history.value.filter(h => !(h.url === entry.url && Date.now() - h.visitedAt < 60_000))
    history.value = [next, ...deduped].slice(0, MAX_HISTORY_ENTRIES)
    await storage().saveState(HISTORY_KEY, history.value).catch(() => {})
  }

  async function deleteHistoryEntry(id: string): Promise<void> {
    history.value = history.value.filter(h => h.id !== id)
    await storage().saveState(HISTORY_KEY, history.value).catch(() => {})
    broadcastSync('state')
  }

  async function clearHistory(): Promise<void> {
    history.value = []
    await storage().saveState(HISTORY_KEY, []).catch(() => {})
    broadcastSync('state')
  }

  // ---- サイト権限 ----
  async function updateSitePermissions(
    siteId: SiteId,
    kind: SiteKind,
    patch: Partial<Omit<SitePermissions, 'siteId' | 'kind' | 'updatedAt'>>
  ): Promise<SitePermissions> {
    const current = getPermissions(siteId, kind)
    const allowedOrigins = patch.allowedOrigins
      ? [...new Set(patch.allowedOrigins.map(o => normalizeHttpOrigin(o)).filter((o): o is string => Boolean(o)))]
      : current.allowedOrigins
    const updated: SitePermissions = {
      ...current,
      ...patch,
      siteId,
      kind,
      allowedOrigins,
      updatedAt: Date.now()
    }
    sitePermissions.value = { ...sitePermissions.value, [siteId]: updated }
    bumpPermissionGeneration(siteId)
    await storage().saveState(PERMISSIONS_KEY, sitePermissions.value).catch(() => {})
    broadcastSync('permissions', siteId)
    syncDynamicApps()
    return updated
  }

  async function addAllowedOrigin(siteId: SiteId, rawOrigin: string): Promise<{ ok: boolean, origin?: string }> {
    const origin = normalizeHttpOrigin(rawOrigin)
    if (!origin) return { ok: false }
    const current = getPermissions(siteId, 'local')
    if (current.allowedOrigins.includes(origin)) return { ok: true, origin }
    await updateSitePermissions(siteId, 'local', {
      allowedOrigins: [...current.allowedOrigins, origin]
    })
    return { ok: true, origin }
  }

  async function removeAllowedOrigin(siteId: SiteId, origin: string): Promise<void> {
    const current = getPermissions(siteId, 'local')
    await updateSitePermissions(siteId, 'local', {
      allowedOrigins: current.allowedOrigins.filter(o => o !== origin)
    })
  }

  async function resetSitePermissions(siteId: SiteId): Promise<void> {
    const { [siteId]: _removed, ...rest } = sitePermissions.value
    sitePermissions.value = rest
    bumpPermissionGeneration(siteId)
    await storage().saveState(PERMISSIONS_KEY, sitePermissions.value).catch(() => {})
    broadcastSync('permissions', siteId)
    syncDynamicApps()
  }

  // ---- サイト永続データ管理（未登録サイト・解除後保持データ含む） ----
  async function noteSiteStorageUsed(siteId: SiteId): Promise<void> {
    const parsed = parseSiteId(siteId)
    const mountName = parsed?.kind === 'local' ? fs.mounts.find(m => m.id === parsed.mountId)?.name : undefined
    const label = formatSiteLabel(siteId, mountName)
    knownStorageSites.value = {
      ...knownStorageSites.value,
      [siteId]: { siteId, label, updatedAt: Date.now() }
    }
    await storage().saveState(KNOWN_SITES_KEY, knownStorageSites.value).catch(() => {})
  }

  async function measureSiteStorage(siteId: SiteId): Promise<number> {
    if (!siteId.startsWith('local:')) return 0
    return useAppStorage(siteStorageKey(siteId), 'data').usage()
  }

  async function readSiteStorageEntries(siteId: SiteId): Promise<Array<[string, string]>> {
    if (!siteId.startsWith('local:')) return []
    const rows = await useAppStorage(siteStorageKey(siteId), 'data').entries<string>('kv:')
    return rows.map(([key, value]) => [key.slice(3), String(value)])
  }

  async function deleteSiteStorageItem(siteId: SiteId, key: string): Promise<void> {
    if (!siteId.startsWith('local:') || isSiteResetting(siteId)) return
    await useAppStorage(siteStorageKey(siteId), 'data').deleteState(`kv:${key}`)
  }

  function registerActiveRuntime(handle: ActiveSiteRuntimeHandle): () => void {
    activeRuntimes.set(handle.id, handle)
    return () => {
      if (activeRuntimes.get(handle.id) === handle) activeRuntimes.delete(handle.id)
    }
  }

  /**
   * 共有サイトデータを、全タブの関連 Web アプリウィンドウおよび Browser ローカルセッションを
   * 終了ガード付きで停止してから安全に消去する。原本ファイルは一切消去しない。
   */
  async function clearSiteData(targetDesktop: ReturnType<typeof useDesktopStore>, siteId: SiteId): Promise<boolean> {
    if (!siteId.startsWith('local:')) return false
    const scopeId = siteStorageKey(siteId)
    const relatedAppIds = webApps.value
      .filter(app => app.siteId === siteId)
      .map(app => `webapp:${app.id}`)

    // Web Locks / BroadcastChannel / localStorage が揃っている環境は完全タブ間排他を使用
    const ok = await resetStorageScope(targetDesktop, scopeId, relatedAppIds)
    if (!ok) {
      // テスト環境（registerDesktop 未実行など）向けの安全なフォールバック停止
      if (typeof navigator === 'undefined' || !navigator.locks?.query) {
        const stopped = await stopSiteRuntimesLocal(siteId, targetDesktop, relatedAppIds)
        if (!stopped) return false
        await useAppStorage(scopeId, 'data').clear()
      } else {
        return false
      }
    }

    bumpPermissionGeneration(siteId)
    virtualServer.revokeSiteSessions(siteId)
    const { [siteId]: _removed, ...rest } = knownStorageSites.value
    knownStorageSites.value = rest
    await storage().saveState(KNOWN_SITES_KEY, knownStorageSites.value).catch(() => {})
    broadcastSync('permissions', siteId)
    return true
  }

  async function stopSiteRuntimesLocal(
    siteId: SiteId,
    targetDesktop: ReturnType<typeof useDesktopStore>,
    relatedAppIds: readonly string[]
  ): Promise<boolean> {
    const webAppWinIds = targetDesktop.windows
      .filter(w => relatedAppIds.includes(w.appId))
      .map(w => w.id)
    if (webAppWinIds.length > 0) {
      const closed = await targetDesktop.closeWindows(webAppWinIds)
      if (!closed) return false
    }
    for (const handle of [...activeRuntimes.values()]) {
      if (handle.siteId !== siteId) continue
      const stopped = await handle.stop()
      if (!stopped) return false
    }
    virtualServer.revokeSiteSessions(siteId)
    bumpPermissionGeneration(siteId)
    return true
  }

  // ---- ローカルプロジェクト登録 ----
  async function registerProject(input: {
    name: string
    rootRef: FileRef
    entryPage?: string
    mode?: VirtualSiteMode
    liveReload?: boolean
  }): Promise<LocalProject> {
    const normalizedRoot: FileRef = { mountId: input.rootRef.mountId, path: normalizeFsPath(input.rootRef.path) }
    const siteId = makeLocalSiteId(normalizedRoot.mountId, normalizedRoot.path)
    const existing = projects.value.find(p => p.siteId === siteId)
    const now = Date.now()
    if (existing) {
      const updated: LocalProject = {
        ...existing,
        name: input.name.trim() || existing.name,
        entryPage: input.entryPage ? (input.entryPage.startsWith('/') ? input.entryPage : `/${input.entryPage}`) : existing.entryPage,
        mode: input.mode ?? existing.mode,
        liveReload: input.liveReload ?? existing.liveReload,
        lastLaunchedAt: now
      }
      projects.value = projects.value.map(p => p.id === existing.id ? updated : p)
      await storage().saveState(PROJECTS_KEY, projects.value).catch(() => {})
      broadcastSync('state')
      return updated
    }
    const created: LocalProject = {
      id: `proj-${crypto.randomUUID()}`,
      name: input.name.trim() || basenameFsPath(normalizedRoot.path) || normalizedRoot.mountId,
      siteId,
      rootRef: normalizedRoot,
      entryPage: input.entryPage ? (input.entryPage.startsWith('/') ? input.entryPage : `/${input.entryPage}`) : '/index.html',
      mode: input.mode ?? 'static',
      liveReload: input.liveReload ?? true,
      lastLaunchedAt: now,
      createdAt: now
    }
    projects.value = [created, ...projects.value]
    await storage().saveState(PROJECTS_KEY, projects.value).catch(() => {})
    broadcastSync('state')
    return created
  }

  async function removeProject(projectId: string): Promise<void> {
    projects.value = projects.value.filter(p => p.id !== projectId)
    await storage().saveState(PROJECTS_KEY, projects.value).catch(() => {})
    broadcastSync('state')
  }

  async function touchProjectLaunch(siteId: SiteId): Promise<void> {
    const target = projects.value.find(p => p.siteId === siteId)
    if (!target) return
    projects.value = projects.value.map(p => p.id === target.id ? { ...p, lastLaunchedAt: Date.now() } : p)
    await storage().saveState(PROJECTS_KEY, projects.value).catch(() => {})
  }

  // ---- 独立 Web アプリ登録・同期・解除 ----
  function findWebAppBySiteId(siteId: SiteId): WebAppRecord | undefined {
    return webApps.value.find(app => app.siteId === siteId)
  }

  function buildDynamicAppMeta(record: WebAppRecord): AppMeta {
    const appId = `webapp:${record.id}`
    const isLocal = record.kind === 'local'
    const scopeId = isLocal ? siteStorageKey(record.siteId) : undefined
    const parsed = parseSiteId(record.siteId)
    const mountName = parsed?.kind === 'local' ? fs.mounts.find(m => m.id === parsed.mountId)?.name : undefined
    const targetLabel = isLocal
      ? `${formatSiteLabel(record.siteId, mountName)} (${record.startUrl})`
      : record.startUrl

    return {
      id: appId,
      origin: 'dynamic',
      appType: 'web-app',
      name: record.name,
      nameKey: '',
      description: {
        ja: record.description || (isLocal ? 'ローカル Web アプリ' : '外部 Web アプリ'),
        en: record.description || (isLocal ? 'Local Web App' : 'External Web App')
      },
      icon: record.icon || 'i-lucide-app-window',
      iconUrl: record.iconUrl,
      themeColor: record.themeColor,
      color: 'sky',
      component: 'AppsBrowserWebApp',
      defaultWidth: 960,
      defaultHeight: 680,
      multiInstance: true,
      category: 'internet',
      defaultArgs: { webAppId: record.id },
      storage: {
        storageKey: scopeId,
        shared: isLocal,
        targetLabel,
        sharedDescription: isLocal
          ? {
              ja: 'Browser と同じローカルサイトの永続データと権限を共有します。削除すると双方に影響しますが、ドライブ上の原本ファイルは残ります。',
              en: 'Shares persistent site data and permissions with Browser. Deleting affects both, while original files on drives are preserved.'
            }
          : {
              ja: '外部 Web アプリは opaque sandbox 内で動作します。ホストブラウザの Cookie や IndexedDB は TxunOS から取得・削除できません。',
              en: 'External Web Apps run inside an opaque sandbox. Host browser cookies and IndexedDB cannot be inspected or cleared from TxunOS.'
            },
        clearWarning: isLocal
          ? {
              ja: '全タブのこの Web アプリと同一サイトを開いている Browser セッションを停止し、共有サイトデータを削除します。原本ファイルは保持されます。',
              en: 'Stop this Web App and any Browser tabs running the same site across all tabs, then delete shared site data. Original local files are preserved.'
            }
          : undefined,
        measureData: isLocal ? () => measureSiteStorage(record.siteId) : async () => 0,
        measureCache: async () => 0,
        clearData: isLocal ? targetDesktop => clearSiteData(targetDesktop, record.siteId) : undefined,
        canClearData: isLocal,
        canDeleteDataOnUnregister: isLocal,
        permissions: () => getPermissionSummaries(record.siteId),
        unregister: ({ deleteSiteData }) => unregisterWebApp(record.id, { deleteSiteData })
      }
    }
  }

  function syncDynamicApps(): void {
    const desiredIds = new Set<string>()
    for (const record of webApps.value) {
      const meta = buildDynamicAppMeta(record)
      desiredIds.add(meta.id)
      desktop.registerApp(meta, { replace: true })
    }
    for (const existing of desktop.apps.slice()) {
      if (existing.origin === 'dynamic' && existing.appType === 'web-app' && existing.id.startsWith('webapp:') && !desiredIds.has(existing.id)) {
        desktop.unregisterApp(existing.id)
      }
    }
  }

  function attachBrowserStorageDescriptor(): void {
    const browserApp = desktop.apps.find(a => a.id === 'browser')
    if (!browserApp) return
    browserApp.storage = {
      storageKey: 'browser',
      shared: false,
      clearWarning: {
        ja: '全タブの Browser と登録済み Web アプリを終了し、ブックマーク・履歴・設定・プロジェクト一覧・サイト権限・Web アプリ登録を削除します。ドライブの原本ファイルは残ります。',
        en: 'Close Browser and registered Web Apps across all tabs, then delete bookmarks, history, settings, projects, site permissions, and Web App registrations. Drive files are preserved.'
      },
      extraScopes: async (): Promise<AppExtraStorageScope[]> => {
        const candidateSiteIds = new Set<SiteId>([
          ...Object.keys(knownStorageSites.value),
          ...projects.value.map(p => p.siteId),
          ...webApps.value.filter(w => w.kind === 'local').map(w => w.siteId)
        ])
        const results: AppExtraStorageScope[] = []
        for (const siteId of candidateSiteIds) {
          if (!siteId.startsWith('local:')) continue
          const bytes = await measureSiteStorage(siteId).catch(() => 0)
          if (bytes <= 0 && !knownStorageSites.value[siteId]) continue
          const parsed = parseSiteId(siteId)
          const mountName = parsed?.kind === 'local' ? fs.mounts.find(m => m.id === parsed.mountId)?.name : undefined
          results.push({
            id: siteId,
            storageKey: siteStorageKey(siteId),
            label: knownStorageSites.value[siteId]?.label || formatSiteLabel(siteId, mountName),
            bytes,
            clear: targetDesktop => clearSiteData(targetDesktop, siteId)
          })
        }
        return results
      }
    }
  }

  async function registerWebApp(input: {
    id?: string
    kind: SiteKind
    siteId: SiteId
    name: string
    description?: string
    icon?: string
    iconUrl?: string
    themeColor?: string
    startUrl: string
    scope?: string
    rootRef?: FileRef
    mode?: VirtualSiteMode
    pinToTaskbar?: boolean
  }): Promise<{ record: WebAppRecord, updated: boolean }> {
    const now = Date.now()
    const cleanName = input.name.trim() || 'Web App'
    const cleanIconUrl = validateIconDataUrl(input.iconUrl)
    const cleanTheme = validateThemeColor(input.themeColor)
    const cleanScope = normalizeWebAppScope(input.kind, input.scope || defaultScopeForSite(input.kind, input.startUrl), input.startUrl)
    const existing = input.id
      ? webApps.value.find(w => w.id === input.id)
      : webApps.value.find(w => w.siteId === input.siteId)

    let record: WebAppRecord
    let updated = false
    if (existing) {
      updated = true
      record = {
        ...existing,
        name: cleanName,
        description: (input.description ?? existing.description).trim(),
        icon: input.icon || existing.icon || 'i-lucide-app-window',
        iconUrl: cleanIconUrl,
        themeColor: cleanTheme,
        startUrl: input.startUrl,
        scope: cleanScope,
        rootRef: input.rootRef ? { mountId: input.rootRef.mountId, path: normalizeFsPath(input.rootRef.path) } : existing.rootRef,
        mode: input.mode ?? existing.mode,
        updatedAt: now
      }
      webApps.value = webApps.value.map(w => w.id === existing.id ? record : w)
    } else {
      record = {
        id: crypto.randomUUID(),
        siteId: input.siteId,
        kind: input.kind,
        name: cleanName,
        description: (input.description ?? '').trim(),
        icon: input.icon || 'i-lucide-app-window',
        iconUrl: cleanIconUrl,
        themeColor: cleanTheme,
        startUrl: input.startUrl,
        scope: cleanScope,
        rootRef: input.rootRef ? { mountId: input.rootRef.mountId, path: normalizeFsPath(input.rootRef.path) } : undefined,
        mode: input.mode,
        createdAt: now,
        updatedAt: now
      }
      webApps.value = [...webApps.value, record]
    }

    await storage().saveState(WEBAPPS_KEY, webApps.value).catch(() => {})
    syncDynamicApps()

    // タスクバーピン留めは desktop.pinnedAppIds のみを正本として更新
    const dynamicAppId = `webapp:${record.id}`
    if (input.pinToTaskbar === true) desktop.pinAppToTaskbar(dynamicAppId)
    else if (input.pinToTaskbar === false) desktop.unpinAppFromTaskbar(dynamicAppId)

    broadcastSync('state')
    return { record, updated }
  }

  async function unregisterWebApp(webAppId: string, options: { deleteSiteData?: boolean } = {}): Promise<boolean> {
    const record = webApps.value.find(w => w.id === webAppId)
    if (!record) return false
    const dynamicAppId = `webapp:${record.id}`

    // 1. まず起動中の該当 Web アプリウィンドウを終了ガード付きで閉じる
    const openIds = desktop.windows.filter(w => w.appId === dynamicAppId).map(w => w.id)
    if (openIds.length > 0) {
      const closed = await desktop.closeWindows(openIds)
      if (!closed) return false
    }

    // 2. 共有サイトデータの同時削除が選択された場合は排他ロック付きで実行
    if (options.deleteSiteData && record.kind === 'local') {
      const cleared = await clearSiteData(desktop, record.siteId)
      if (!cleared) return false
    } else if (record.kind === 'local') {
      // 保持選択時は未登録サイトデータとして引き続き Settings / Browser から確認・削除できるよう記録
      const bytes = await measureSiteStorage(record.siteId).catch(() => 0)
      if (bytes > 0) await noteSiteStorageUsed(record.siteId)
    }

    webApps.value = webApps.value.filter(w => w.id !== webAppId)
    await storage().saveState(WEBAPPS_KEY, webApps.value).catch(() => {})
    desktop.unregisterApp(dynamicAppId)
    broadcastSync('state')
    return true
  }

  // ---- タブ・複数ウィンドウ管理 ----
  function getWindowBucket(windowId: string): WindowTabBucket {
    let bucket = windowBuckets.value[windowId]
    if (!bucket) {
      bucket = { activeTabId: '', tabs: [] }
      windowBuckets.value = { ...windowBuckets.value, [windowId]: bucket }
    }
    return bucket
  }

  function registerWindowBucket(windowId: string, initialTabs?: BrowserTab[], activeTabId?: string): WindowTabBucket {
    const existing = windowBuckets.value[windowId]
    if (existing && existing.tabs.length > 0) return existing
    const tabs = initialTabs && initialTabs.length > 0 ? initialTabs : [createHomeTab()]
    const bucket: WindowTabBucket = {
      tabs,
      activeTabId: activeTabId && tabs.some(t => t.id === activeTabId) ? activeTabId : tabs[0]!.id
    }
    windowBuckets.value = { ...windowBuckets.value, [windowId]: bucket }
    scheduleSessionSave()
    return bucket
  }

  function unregisterWindowBucket(windowId: string): void {
    const bucket = windowBuckets.value[windowId]
    if (bucket) {
      for (const tab of bucket.tabs) {
        clearDevToolsForTab(tab.id)
        const timer = liveReloadTimers.get(tab.id)
        if (timer) {
          clearTimeout(timer)
          liveReloadTimers.delete(tab.id)
        }
      }
    }
    const { [windowId]: _removed, ...rest } = windowBuckets.value
    windowBuckets.value = rest
    scheduleSessionSave()
  }

  function getBrowserWindowIds(): string[] {
    return desktop.windows
      .filter(w => w.appId === 'browser')
      .map(w => w.id)
  }

  function restorePreviousSessionForWindow(windowId: string): BrowserTab[] | null {
    if (!settings.value.restoreSession || !savedSession.value?.windows.length) return null
    // まだ復元されていない最初の保存済みウィンドウ構成を適用
    const usedIds = new Set(Object.keys(windowBuckets.value))
    const candidate = savedSession.value.windows.find(w => !usedIds.has(w.windowId)) ?? savedSession.value.windows[0]
    if (!candidate || !candidate.tabs.length) return null

    const restoredTabs: BrowserTab[] = []
    for (const raw of candidate.tabs) {
      // 削除進行中のローカルサイトは復元しない（安全側）
      if (raw.kind === 'local' && raw.localRoot) {
        const sid = makeLocalSiteId(raw.localRoot.mountId, raw.localRoot.path)
        if (isSiteResetting(sid)) continue
      }
      const isActive = raw.id === candidate.activeTabId
      restoredTabs.push(fromPersistedTab(raw, isActive))
    }
    if (!restoredTabs.length) return null
    const activeId = restoredTabs.some(t => t.id === candidate.activeTabId) ? candidate.activeTabId : restoredTabs[0]!.id
    // アクティブタブが lazy にならないよう確実に解除
    for (const tab of restoredTabs) {
      if (tab.id === activeId) {
        tab.lazy = false
      }
    }
    registerWindowBucket(windowId, restoredTabs, activeId)
    return restoredTabs
  }

  function scheduleSessionSave(): void {
    if (typeof window === 'undefined' || resetting('browser')) return
    clearTimeout(sessionSaveTimer)
    sessionSaveTimer = setTimeout(() => {
      void persistSessionNow()
    }, 400)
  }

  async function persistSessionNow(): Promise<void> {
    if (resetting('browser')) return
    const windows = Object.entries(windowBuckets.value)
      .filter(([, bucket]) => bucket.tabs.length > 0)
      .map(([windowId, bucket]) => ({
        windowId,
        activeTabId: bucket.activeTabId,
        tabs: bucket.tabs.map(toPersistedTab)
      }))
    const snapshot: PersistedBrowserSession = {
      version: 1,
      windows,
      updatedAt: Date.now()
    }
    savedSession.value = snapshot
    await storage().saveState(SESSION_KEY, snapshot).catch(() => {})
  }

  function pushClosedTab(tab: BrowserTab): void {
    if (tab.kind === 'home') return
    closedTabs.value = [toPersistedTab(tab), ...closedTabs.value].slice(0, MAX_CLOSED_TABS)
  }

  function popClosedTab(): BrowserTab | null {
    const next = closedTabs.value[0]
    if (!next) return null
    closedTabs.value = closedTabs.value.slice(1)
    if (next.kind === 'local' && next.localRoot) {
      const sid = makeLocalSiteId(next.localRoot.mountId, next.localRoot.path)
      if (isSiteResetting(sid)) return null
    }
    return fromPersistedTab({ ...next, id: `tab-${crypto.randomUUID()}` }, true)
  }

  function reorderTabs(windowId: string, fromIndex: number, toIndex: number): void {
    const bucket = windowBuckets.value[windowId]
    if (!bucket) return
    if (fromIndex < 0 || toIndex < 0 || fromIndex >= bucket.tabs.length || toIndex >= bucket.tabs.length || fromIndex === toIndex) return
    const next = bucket.tabs.slice()
    const [moved] = next.splice(fromIndex, 1)
    if (!moved) return
    next.splice(toIndex, 0, moved)
    // ピン留めタブは常に先頭グループへ整列
    next.sort((a, b) => Number(b.pinned) - Number(a.pinned))
    bucket.tabs = next
    scheduleSessionSave()
  }

  function togglePinTab(windowId: string, tabId: string): void {
    const bucket = windowBuckets.value[windowId]
    if (!bucket) return
    const tab = bucket.tabs.find(t => t.id === tabId)
    if (!tab) return
    tab.pinned = !tab.pinned
    bucket.tabs = bucket.tabs.slice().sort((a, b) => Number(b.pinned) - Number(a.pinned))
    scheduleSessionSave()
  }

  function duplicateTab(windowId: string, tabId: string): BrowserTab | null {
    const bucket = windowBuckets.value[windowId]
    if (!bucket) return null
    const idx = bucket.tabs.findIndex(t => t.id === tabId)
    const source = bucket.tabs[idx]
    if (!source) return null
    if (source.kind === 'local' && source.localRoot) {
      if (isSiteResetting(makeLocalSiteId(source.localRoot.mountId, source.localRoot.path))) return null
    }
    const clone = fromPersistedTab({ ...toPersistedTab(source), id: `tab-${crypto.randomUUID()}`, pinned: false }, true)
    bucket.tabs.splice(idx + 1, 0, clone)
    bucket.activeTabId = clone.id
    scheduleSessionSave()
    return clone
  }

  function moveTabToWindow(sourceWindowId: string, tabId: string, targetWindowId: string): boolean {
    if (sourceWindowId === targetWindowId) return false
    const sourceBucket = windowBuckets.value[sourceWindowId]
    const targetBucket = windowBuckets.value[targetWindowId]
    if (!sourceBucket || !targetBucket) return false
    const idx = sourceBucket.tabs.findIndex(t => t.id === tabId)
    if (idx === -1) return false
    const tab = sourceBucket.tabs[idx]!
    if (tab.kind === 'local' && tab.localRoot) {
      if (isSiteResetting(makeLocalSiteId(tab.localRoot.mountId, tab.localRoot.path))) return false
    }
    sourceBucket.tabs.splice(idx, 1)
    if (sourceBucket.tabs.length === 0) {
      const home = createHomeTab()
      sourceBucket.tabs.push(home)
      sourceBucket.activeTabId = home.id
    } else if (sourceBucket.activeTabId === tabId) {
      sourceBucket.activeTabId = sourceBucket.tabs[Math.min(idx, sourceBucket.tabs.length - 1)]!.id
    }
    targetBucket.tabs.push(tab)
    targetBucket.tabs.sort((a, b) => Number(b.pinned) - Number(a.pinned))
    targetBucket.activeTabId = tab.id
    desktop.focusWindow(targetWindowId)
    scheduleSessionSave()
    return true
  }

  function detachTabToNewWindow(sourceWindowId: string, tabId: string): string | null {
    const browserApp = desktop.apps.find(a => a.id === 'browser')
    const sourceBucket = windowBuckets.value[sourceWindowId]
    if (!browserApp || !sourceBucket) return null
    const idx = sourceBucket.tabs.findIndex(t => t.id === tabId)
    if (idx === -1) return null
    const tab = sourceBucket.tabs[idx]!
    if (tab.kind === 'local' && tab.localRoot) {
      if (isSiteResetting(makeLocalSiteId(tab.localRoot.mountId, tab.localRoot.path))) return null
    }
    const newWinId = desktop.openWindow(browserApp, { args: { detachedTab: true } }, true)
    sourceBucket.tabs.splice(idx, 1)
    if (sourceBucket.tabs.length === 0) {
      const home = createHomeTab()
      sourceBucket.tabs.push(home)
      sourceBucket.activeTabId = home.id
    } else if (sourceBucket.activeTabId === tabId) {
      sourceBucket.activeTabId = sourceBucket.tabs[Math.min(idx, sourceBucket.tabs.length - 1)]!.id
    }
    registerWindowBucket(newWinId, [tab], tab.id)
    scheduleSessionSave()
    return newWinId
  }

  function suspendTab(windowId: string, tabId: string): void {
    const bucket = windowBuckets.value[windowId]
    const tab = bucket?.tabs.find(t => t.id === tabId)
    if (!tab || tab.kind === 'home') return
    tab.suspended = true
    tab.isLoading = false
    tab.pendingReload = false
  }

  function unsuspendTab(windowId: string, tabId: string): void {
    const bucket = windowBuckets.value[windowId]
    const tab = bucket?.tabs.find(t => t.id === tabId)
    if (!tab) return
    if (tab.kind === 'local' && tab.localRoot) {
      if (isSiteResetting(makeLocalSiteId(tab.localRoot.mountId, tab.localRoot.path))) return
    }
    if (tab.suspended || tab.lazy) {
      tab.suspended = false
      tab.lazy = false
      tab.isLoading = tab.kind !== 'home'
      tab.revision++
    }
    tab.lastActiveAt = Date.now()
  }

  // ---- DevTools リングバッファ（500 件上限） ----
  function appendConsoleLog(tabId: string, entry: DevToolsConsoleEntry): void {
    const current = devToolsConsole.value[tabId] ?? []
    const next = current.length >= MAX_DEVTOOLS_ENTRIES
      ? [...current.slice(current.length - MAX_DEVTOOLS_ENTRIES + 1), entry]
      : [...current, entry]
    devToolsConsole.value = { ...devToolsConsole.value, [tabId]: next }
  }

  function appendNetworkLog(tabId: string, entry: DevToolsNetworkEntry): void {
    const current = devToolsNetwork.value[tabId] ?? []
    const next = current.length >= MAX_DEVTOOLS_ENTRIES
      ? [...current.slice(current.length - MAX_DEVTOOLS_ENTRIES + 1), entry]
      : [...current, entry]
    devToolsNetwork.value = { ...devToolsNetwork.value, [tabId]: next }
  }

  function clearDevToolsForTab(tabId: string, kind?: 'console' | 'network'): void {
    if (!kind || kind === 'console') {
      const { [tabId]: _c, ...restC } = devToolsConsole.value
      devToolsConsole.value = restC
    }
    if (!kind || kind === 'network') {
      const { [tabId]: _n, ...restN } = devToolsNetwork.value
      devToolsNetwork.value = restN
    }
  }

  // ---- ダウンロード管理（Core FS 統合・既存ファイル保護・ストリーミング保存） ----
  async function reserveAvailableDownloadTarget(
    dir: FileRef,
    baseFilename: string,
    startIndex = 0
  ): Promise<{ filename: string, targetRef: FileRef, reserveKey: string, nextIndex: number }> {
    const normalizedDir = normalizeFsPath(dir.path)
    for (let i = Math.max(0, startIndex); i < 1000; i++) {
      const candidateName = numberedDownloadFilename(baseFilename, i)
      const candidatePath = joinFsPath(normalizedDir, candidateName)
      const reserveKey = `${dir.mountId}:${candidatePath}`
      if (reservedDownloadPaths.has(reserveKey)) continue
      const exists = await fs.exists({ mountId: dir.mountId, path: candidatePath }).catch(() => false)
      if (exists || reservedDownloadPaths.has(reserveKey)) continue
      reservedDownloadPaths.add(reserveKey)
      return {
        filename: candidateName,
        targetRef: { mountId: dir.mountId, path: candidatePath },
        reserveKey,
        nextIndex: i + 1
      }
    }
    const uniqueSuffix = crypto.randomUUID().slice(0, 8)
    const dot = baseFilename.lastIndexOf('.')
    const fallbackName = dot > 0 && dot < baseFilename.length - 1
      ? `${baseFilename.slice(0, dot)} (${uniqueSuffix})${baseFilename.slice(dot)}`
      : `${baseFilename} (${uniqueSuffix})`
    const fallbackPath = joinFsPath(normalizedDir, fallbackName)
    const reserveKey = `${dir.mountId}:${fallbackPath}`
    reservedDownloadPaths.add(reserveKey)
    return {
      filename: fallbackName,
      targetRef: { mountId: dir.mountId, path: fallbackPath },
      reserveKey,
      nextIndex: 1000
    }
  }

  async function startDownload(options: {
    url: string
    suggestedName?: string
    targetDir?: FileRef
    conflictStrategy?: 'rename' | 'overwrite' | 'prompt'
    confirmOverwrite?: (targetRef: FileRef) => Promise<'overwrite' | 'rename' | 'cancel'>
  }): Promise<DownloadRecord> {
    const dir: FileRef = {
      mountId: (options.targetDir ?? settings.value.defaultDownloadDir).mountId,
      path: normalizeFsPath((options.targetDir ?? settings.value.defaultDownloadDir).path)
    }
    const rawName = options.suggestedName || (() => {
      try {
        const parsed = parseVirtualLocalUrl(options.url)
        if (parsed) return basenameFsPath(parsed.pagePath) || 'index.html'
        const u = new URL(options.url)
        return u.pathname.split('/').pop() || 'download'
      } catch {
        return 'download'
      }
    })()
    const baseFilename = sanitizeDownloadFilename(rawName)
    const baseTargetRef: FileRef = {
      mountId: dir.mountId,
      path: joinFsPath(dir.path, baseFilename)
    }

    const record: DownloadRecord = {
      id: `dl-${crypto.randomUUID()}`,
      url: options.url,
      filename: baseFilename,
      targetRef: baseTargetRef,
      status: 'in-progress',
      receivedBytes: 0,
      startedAt: Date.now()
    }
    downloads.value = [record, ...downloads.value].slice(0, 100)

    const controller = new AbortController()
    downloadControllers.set(record.id, controller)

    const updateRecord = (patch: Partial<DownloadRecord>) => {
      downloads.value = downloads.value.map(item => item.id === record.id ? { ...item, ...patch } : item)
    }

    let activeReserveKey: string | null = null
    let responseStream: ReadableStream<Uint8Array> | null = null

    const releaseReservation = () => {
      if (activeReserveKey) {
        reservedDownloadPaths.delete(activeReserveKey)
        activeReserveKey = null
      }
    }

    try {
      await fs.mkdir(dir, true).catch(() => {})
      controller.signal.throwIfAborted()

      // 衝突解決ポリシー（既定は既存ファイル保護の連番別名保存）
      const strategy = options.conflictStrategy ?? 'rename'
      let allowOverwrite = false
      const baseReserveKey = `${dir.mountId}:${baseTargetRef.path}`

      if (strategy === 'prompt' && options.confirmOverwrite) {
        const baseExists = reservedDownloadPaths.has(baseReserveKey)
          || await fs.exists(baseTargetRef).catch(() => false)
        controller.signal.throwIfAborted()
        if (baseExists) {
          const decision = await options.confirmOverwrite(baseTargetRef)
          controller.signal.throwIfAborted()
          if (decision === 'cancel') {
            controller.abort()
            updateRecord({ status: 'cancelled', completedAt: Date.now() })
            return downloads.value.find(item => item.id === record.id) ?? record
          }
          allowOverwrite = decision === 'overwrite' && !reservedDownloadPaths.has(baseReserveKey)
        }
      } else if (strategy === 'overwrite') {
        allowOverwrite = !reservedDownloadPaths.has(baseReserveKey)
      }

      // 既存ファイルを変更する前にダウンロード元（ローカル Blob または外部 HTTP ストリーム）を確保
      const parsedLocal = parseVirtualLocalUrl(options.url)
      let knownTotalBytes: number | undefined
      let getWriteInput: () => Blob | ReadableStream<Uint8Array>

      if (parsedLocal) {
        const fileAbs = joinFsPath(parsedLocal.rootRef.path, parsedLocal.pagePath)
        const blob = await fs.readFileBlob({ mountId: parsedLocal.rootRef.mountId, path: fileAbs })
        controller.signal.throwIfAborted()
        knownTotalBytes = blob.size
        updateRecord({ totalBytes: blob.size })
        getWriteInput = () => (typeof blob.stream === 'function' ? blob.stream() : blob)
      } else {
        const res = await fetch(options.url, { signal: controller.signal })
        if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`)
        const lenHeader = res.headers.get('content-length')
        const parsedLen = lenHeader ? Number(lenHeader) : undefined
        if (parsedLen !== undefined && Number.isFinite(parsedLen) && parsedLen >= 0) {
          knownTotalBytes = parsedLen
          updateRecord({ totalBytes: parsedLen })
        }
        if (res.body) {
          responseStream = res.body
          const stream = res.body
          getWriteInput = () => stream
        } else {
          const blob = await res.blob()
          controller.signal.throwIfAborted()
          knownTotalBytes = blob.size
          updateRecord({ totalBytes: blob.size })
          getWriteInput = () => blob
        }
      }

      let attemptIndex = 0
      let writtenBytes = 0
      let completed = false

      for (let retries = 0; retries < 64; retries++) {
        controller.signal.throwIfAborted()
        let currentFilename: string
        let currentRef: FileRef
        let nextIndex = attemptIndex + 1
        const useOverwrite = allowOverwrite && retries === 0 && !reservedDownloadPaths.has(baseReserveKey)

        if (useOverwrite) {
          reservedDownloadPaths.add(baseReserveKey)
          activeReserveKey = baseReserveKey
          currentFilename = baseFilename
          currentRef = baseTargetRef
        } else {
          const reserved = await reserveAvailableDownloadTarget(dir, baseFilename, attemptIndex)
          activeReserveKey = reserved.reserveKey
          currentFilename = reserved.filename
          currentRef = reserved.targetRef
          nextIndex = reserved.nextIndex
        }

        updateRecord({ filename: currentFilename, targetRef: currentRef })

        try {
          await fs.writeFile(currentRef, getWriteInput(), {
            overwrite: useOverwrite,
            signal: controller.signal,
            onProgress: (bytes) => {
              writtenBytes = bytes
              updateRecord({ receivedBytes: bytes })
            }
          })
          completed = true
          break
        } catch (writeError) {
          const mapped = mapFileSystemError(writeError, currentRef.path)
          const isCollision = !useOverwrite
            && !controller.signal.aborted
            && (mapped.code === 'ALREADY_EXISTS' || mapped.code === 'TYPE_CONFLICT')
            && (!responseStream || !responseStream.locked)
          if (isCollision) {
            releaseReservation()
            attemptIndex = nextIndex
            continue
          }
          throw writeError
        }
      }

      if (!completed) {
        throw new Error('Could not allocate an available filename for download')
      }

      const finalBytes = writtenBytes > 0 ? writtenBytes : (knownTotalBytes ?? 0)
      updateRecord({ status: 'completed', receivedBytes: finalBytes, completedAt: Date.now() })
    } catch (error) {
      if (responseStream && !responseStream.locked) {
        await responseStream.cancel().catch(() => {})
      }
      if (controller.signal.aborted) {
        updateRecord({ status: 'cancelled', completedAt: Date.now() })
      } else {
        updateRecord({
          status: 'failed',
          error: error instanceof Error ? error.message : String(error),
          completedAt: Date.now()
        })
      }
    } finally {
      releaseReservation()
      downloadControllers.delete(record.id)
    }

    return downloads.value.find(item => item.id === record.id) ?? record
  }

  function cancelDownload(id: string): void {
    downloadControllers.get(id)?.abort()
  }

  function clearCompletedDownloads(): void {
    downloads.value = downloads.value.filter(d => d.status === 'in-progress')
  }

  function hasActiveDownloads(): boolean {
    return downloads.value.some(d => d.status === 'in-progress')
  }

  // ---- ライブリロード（保存済みファイル変更購読・デバウンス・非表示保留） ----
  function isWindowVisible(windowId: string): boolean {
    const win = desktop.getWindowById(windowId)
    return Boolean(win && !win.isMinimized && win.virtualDesktopId === desktop.activeVirtualDesktopId)
  }

  function handleFileSystemChange(change: FileSystemChange): void {
    if (!('target' in change)) return
    const refs: FileRef[] = [change.target]
    if ('source' in change) refs.push(change.source)

    for (const [windowId, bucket] of Object.entries(windowBuckets.value)) {
      const visibleWin = isWindowVisible(windowId)
      for (const tab of bucket.tabs) {
        if (tab.kind !== 'local' || !tab.localRoot || !tab.liveReload || tab.suspended || tab.lazy) continue
        const matched = refs.some(ref =>
          ref.mountId === tab.localRoot!.mountId && isPathWithinRoot(tab.localRoot!.path, ref.path)
        )
        if (!matched) continue

        const isVisibleTab = visibleWin && bucket.activeTabId === tab.id
        if (!isVisibleTab) {
          tab.pendingReload = true
          continue
        }

        const existingTimer = liveReloadTimers.get(tab.id)
        if (existingTimer) clearTimeout(existingTimer)
        liveReloadTimers.set(tab.id, setTimeout(() => {
          liveReloadTimers.delete(tab.id)
          if (tab.suspended || tab.lazy) return
          if (isWindowVisible(windowId) && bucket.activeTabId === tab.id) {
            tab.pendingReload = false
            tab.revision++
          } else {
            tab.pendingReload = true
          }
        }, LIVE_RELOAD_DEBOUNCE_MS))
      }
    }
  }

  const unsubFs = fs.subscribe(handleFileSystemChange)

  // ---- 自動休止チェッカー（編集中・外部ページ・アクティブタブは保護） ----
  if (typeof window !== 'undefined') {
    suspendInterval = setInterval(() => {
      const minutes = settings.value.autoSuspendMinutes
      if (!minutes || minutes <= 0) return
      const thresholdMs = minutes * 60_000
      const now = Date.now()
      for (const [windowId, bucket] of Object.entries(windowBuckets.value)) {
        const winVisible = isWindowVisible(windowId)
        for (const tab of bucket.tabs) {
          if (tab.kind !== 'local') continue // 外部ページは内部状態が判定不能なため自動休止から保護（Q22）
          if (tab.suspended || tab.lazy || tab.pinned || tab.hasUserActivity) continue
          if (winVisible && bucket.activeTabId === tab.id) continue
          if (now - tab.lastActiveAt >= thresholdMs) {
            suspendTab(windowId, tab.id)
          }
        }
      }
    }, 30_000)
  }

  // ---- Core リセット停止フック & onStorageClear & タブ間同期 ----
  const unsubStopHook = registerStorageStopHook(async (scopeId, _token, targetDesktop) => {
    if (scopeId === 'browser') {
      const webAppIds = webApps.value.map(w => `webapp:${w.id}`)
      const winIds = targetDesktop.windows.filter(w => webAppIds.includes(w.appId)).map(w => w.id)
      if (winIds.length > 0 && !(await targetDesktop.closeWindows(winIds))) return false
      for (const handle of [...activeRuntimes.values()]) {
        if (!(await handle.stop())) return false
      }
      return true
    }
    if (scopeId.startsWith('browser-site:')) {
      const matchedSites = new Set<SiteId>()
      for (const handle of activeRuntimes.values()) {
        if (siteStorageKey(handle.siteId) === scopeId) matchedSites.add(handle.siteId)
      }
      for (const siteId of matchedSites) {
        const related = webApps.value.filter(w => w.siteId === siteId).map(w => `webapp:${w.id}`)
        if (!(await stopSiteRuntimesLocal(siteId, targetDesktop, related))) return false
      }
      return true
    }
    return true
  })

  const unsubStorageClear = onStorageClear((id, area) => {
    if (area !== 'data') return
    if (id === 'browser') {
      bookmarks.value = []
      settings.value = { ...DEFAULT_BROWSER_SETTINGS, defaultDownloadDir: { ...DEFAULT_BROWSER_SETTINGS.defaultDownloadDir } }
      history.value = []
      sitePermissions.value = {}
      projects.value = []
      webApps.value = []
      knownStorageSites.value = {}
      savedSession.value = null
      closedTabs.value = []
      isInitialized.value = false
      syncDynamicApps()
      return
    }
    if (id.startsWith('browser-site:')) {
      for (const siteId of Object.keys(knownStorageSites.value)) {
        if (siteStorageKey(siteId) === id) {
          bumpPermissionGeneration(siteId)
          virtualServer.revokeSiteSessions(siteId)
          const { [siteId]: _removed, ...rest } = knownStorageSites.value
          knownStorageSites.value = rest
        }
      }
    }
  })

  if (syncChannel) {
    syncChannel.onmessage = (e: MessageEvent) => {
      const msg = e.data as { kind?: string, siteId?: SiteId } | null
      if (msg?.siteId) bumpPermissionGeneration(msg.siteId)
      void initialize(true)
    }
  }

  onScopeDispose(() => {
    unsubFs()
    unsubStopHook()
    unsubStorageClear()
    clearTimeout(sessionSaveTimer)
    if (suspendInterval) clearInterval(suspendInterval)
    for (const timer of liveReloadTimers.values()) clearTimeout(timer)
    liveReloadTimers.clear()
    syncChannel?.close()
  })

  return {
    isInitialized,
    bookmarks,
    settings,
    history,
    sitePermissions,
    permissionGenerations,
    projects,
    webApps,
    knownStorageSites,
    savedSession,
    closedTabs,
    downloads,
    windowBuckets,
    devToolsConsole,
    devToolsNetwork,
    getVirtualServer: () => virtualServer,
    initialize,
    isSiteResetting,
    getPermissionGeneration,
    bumpPermissionGeneration,
    getPermissions,
    getPermissionSummaries,
    addBookmark,
    removeBookmark,
    toggleBookmark,
    updateSettings,
    recordHistory,
    deleteHistoryEntry,
    clearHistory,
    updateSitePermissions,
    addAllowedOrigin,
    removeAllowedOrigin,
    resetSitePermissions,
    noteSiteStorageUsed,
    measureSiteStorage,
    readSiteStorageEntries,
    deleteSiteStorageItem,
    registerActiveRuntime,
    clearSiteData,
    registerProject,
    removeProject,
    touchProjectLaunch,
    findWebAppBySiteId,
    registerWebApp,
    unregisterWebApp,
    syncDynamicApps,
    attachBrowserStorageDescriptor,
    getWindowBucket,
    registerWindowBucket,
    unregisterWindowBucket,
    getBrowserWindowIds,
    restorePreviousSessionForWindow,
    scheduleSessionSave,
    persistSessionNow,
    pushClosedTab,
    popClosedTab,
    reorderTabs,
    togglePinTab,
    duplicateTab,
    moveTabToWindow,
    detachTabToNewWindow,
    suspendTab,
    unsuspendTab,
    appendConsoleLog,
    appendNetworkLog,
    clearDevToolsForTab,
    startDownload,
    cancelDownload,
    clearCompletedDownloads,
    hasActiveDownloads,
    makeLocalSiteId,
    makeExternalSiteId,
    dirnameFsPath
  }
})

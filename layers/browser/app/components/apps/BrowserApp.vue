<script setup lang="ts">
import { useIntentStore } from '#layers/txunos-core/app/stores/intent'
import { basenameFsPath, dirnameFsPath, normalizeFsPath } from '#layers/txunos-core/app/utils/filesystem-path'
import type { FileRef } from '#layers/txunos-core/app/utils/filesystem-types'
import {
  createHomeTab,
  createLocalTab,
  createWebTab,
  normalizeLocalEntryPage,
  useBrowserStore
} from '../../stores/browser'
import type { BrowserTab, BrowserTabHistoryEntry } from '../../types/browser'
import type { VirtualSiteMode } from '../../types/runtime'
import type { LocalProject, WebAppRecord } from '../../types/site'
import {
  classifyAddressInput,
  formatVirtualLocalUrl,
  makeExternalSiteId,
  makeLocalSiteId,
  parseVirtualLocalUrl
} from '../../utils/address'
import { isHtmlPath } from '../../utils/mime'
import { isPathWithinRoot } from '../../utils/path-security'
import BrowserAddressBar from '../browser/BrowserAddressBar.vue'
import BrowserDevTools from '../browser/BrowserDevTools.vue'
import BrowserDownloads from '../browser/BrowserDownloads.vue'
import BrowserExternalFrame from '../browser/BrowserExternalFrame.vue'
import BrowserHome from '../browser/BrowserHome.vue'
import BrowserLocalFrame from '../browser/BrowserLocalFrame.vue'
import BrowserSettingsPanel from '../browser/BrowserSettingsPanel.vue'
import BrowserSiteInfoPopover from '../browser/BrowserSiteInfoPopover.vue'
import BrowserTabBar from '../browser/BrowserTabBar.vue'
import BrowserWebAppDialog from '../browser/BrowserWebAppDialog.vue'

const { windowId } = defineProps<{ windowId: string }>()

const { t } = useI18n()
const browser = useBrowserStore()
const desktop = useDesktopStore()
const fs = useFileSystem()
const intentStore = useIntentStore()
const { resolveCandidates, dispatchIntent } = useIntent(windowId)
const fileDialog = useFileDialog(windowId)
const dialog = useWindowDialog(windowId)
const { notify } = useDesktopNotification()

const addressBarRef = ref<{ focusAddress?: () => void } | null>(null)
const showSettings = ref(false)
const showSiteInfo = ref(false)
const showDownloads = ref(false)
const showDevTools = ref(false)
const showWebAppDialog = ref(false)
const editingWebApp = ref<WebAppRecord | null>(null)
const deviceWidth = ref<number | null>(null)
const deviceHeight = ref<number | null>(null)

// ウィンドウ初期バケットのセットアップ（別ウィンドウからのタブ分離・引数起動・Intent 待ちに対応）
const winArgs = desktop.getWindowById(windowId)?.args
const hasPreexistingBucket = Boolean(browser.windowBuckets[windowId]?.tabs.length)
const openedWithExplicitArgs = Boolean(winArgs?.detachedTab || winArgs?.openUrl || winArgs?.openLocal)

if (!hasPreexistingBucket) {
  if (intentStore.hasPending(windowId)) {
    browser.windowBuckets[windowId] = { activeTabId: '', tabs: [] }
  } else if (typeof winArgs?.openUrl === 'string' && winArgs.openUrl) {
    const tab = createTabFromTargetUrl(winArgs.openUrl)
    browser.registerWindowBucket(windowId, [tab], tab.id)
  } else if (winArgs?.openLocal && typeof winArgs.openLocal === 'object') {
    const localArg = winArgs.openLocal as { rootRef?: FileRef, pagePath?: string, query?: string, hash?: string, mode?: VirtualSiteMode }
    if (localArg.rootRef) {
      const tab = createLocalTab({
        rootRef: localArg.rootRef,
        pagePath: localArg.pagePath || '/index.html',
        query: localArg.query,
        hash: localArg.hash,
        mode: localArg.mode
      })
      browser.registerWindowBucket(windowId, [tab], tab.id)
    } else {
      browser.registerWindowBucket(windowId)
    }
  } else {
    browser.registerWindowBucket(windowId)
  }
}

const bucket = computed(() => browser.getWindowBucket(windowId))
const tabs = computed(() => bucket.value.tabs)
const activeTabId = computed({
  get: () => bucket.value.activeTabId,
  set: (id: string) => {
    bucket.value.activeTabId = id
    browser.scheduleSessionSave()
  }
})
const activeTab = computed<BrowserTab | undefined>(() =>
  tabs.value.find(tab => tab.id === activeTabId.value)
)

const isWindowVisible = computed(() => {
  const win = desktop.getWindowById(windowId)
  return Boolean(win && !win.isMinimized && win.virtualDesktopId === desktop.activeVirtualDesktopId)
})

const activeDownloadsCount = computed(() =>
  browser.downloads.filter(dl => dl.status === 'in-progress').length
)

const canGoBack = computed(() => Boolean(activeTab.value && activeTab.value.historyIndex > 0))
const canGoForward = computed(() => Boolean(activeTab.value && activeTab.value.historyIndex < activeTab.value.history.length - 1))

const isBookmarked = computed(() =>
  Boolean(activeTab.value?.url && browser.bookmarks.some(bm => bm.url === activeTab.value?.url))
)

const activeSiteId = computed(() => {
  const tab = activeTab.value
  if (!tab) return null
  if (tab.kind === 'local' && tab.localRoot) return makeLocalSiteId(tab.localRoot.mountId, tab.localRoot.path)
  if (tab.kind === 'web' && tab.url) return makeExternalSiteId(tab.url)
  return null
})

const isRegisteredWebApp = computed(() =>
  Boolean(activeSiteId.value && browser.findWebAppBySiteId(activeSiteId.value))
)

function createTabFromTargetUrl(raw: string): BrowserTab {
  const parsedLocal = parseVirtualLocalUrl(raw)
  if (parsedLocal) {
    const project = browser.projects.find(p => p.siteId === makeLocalSiteId(parsedLocal.rootRef.mountId, parsedLocal.rootRef.path))
    return createLocalTab({
      rootRef: parsedLocal.rootRef,
      pagePath: parsedLocal.pagePath,
      query: parsedLocal.query,
      hash: parsedLocal.hash,
      mode: project?.mode ?? 'static',
      liveReload: project?.liveReload ?? true
    })
  }
  return createWebTab(raw)
}

function closeOverlays(): void {
  showSettings.value = false
  showSiteInfo.value = false
  showDownloads.value = false
  showWebAppDialog.value = false
  editingWebApp.value = null
}

function insertTab(tab: BrowserTab): void {
  bucket.value.tabs.push(tab)
  bucket.value.tabs.sort((a, b) => Number(b.pinned) - Number(a.pinned))
  activeTabId.value = tab.id
  browser.scheduleSessionSave()
}

function addTab(): void {
  closeOverlays()
  if (browser.settings.homeMode === 'custom' && browser.settings.homeUrl) {
    insertTab(createWebTab(browser.settings.homeUrl))
  } else {
    insertTab(createHomeTab())
  }
}

function selectTab(tabId: string): void {
  const previousId = activeTabId.value
  const target = tabs.value.find(tab => tab.id === tabId)
  if (!target) return
  activeTabId.value = tabId
  if (previousId !== tabId) {
    if (target.lazy || target.suspended) {
      browser.unsuspendTab(windowId, tabId)
    } else if (target.pendingReload) {
      target.pendingReload = false
      target.revision++
    }
    target.lastActiveAt = Date.now()
  }
}

function closeTab(tabId: string): void {
  const idx = bucket.value.tabs.findIndex(tab => tab.id === tabId)
  if (idx === -1) return
  const target = bucket.value.tabs[idx]!
  if (bucket.value.tabs.length === 1 && target.kind === 'home') return

  browser.pushClosedTab(target)
  browser.clearDevToolsForTab(tabId)
  bucket.value.tabs.splice(idx, 1)

  if (bucket.value.tabs.length === 0) {
    const home = createHomeTab()
    bucket.value.tabs.push(home)
    activeTabId.value = home.id
  } else if (activeTabId.value === tabId) {
    const next = bucket.value.tabs[Math.min(idx, bucket.value.tabs.length - 1)]!
    activeTabId.value = next.id
    if (next.lazy || next.suspended) browser.unsuspendTab(windowId, next.id)
  }
  browser.scheduleSessionSave()
}

function reopenClosedTab(): void {
  const restored = browser.popClosedTab()
  if (!restored) return
  insertTab(restored)
}

function pushTabHistory(tab: BrowserTab, entry: BrowserTabHistoryEntry): void {
  tab.history.splice(tab.historyIndex + 1)
  tab.history.push(entry)
  if (tab.history.length > 100) {
    tab.history.splice(0, tab.history.length - 100)
  }
  tab.historyIndex = tab.history.length - 1
}

function resolveTabEntryPage(tab: BrowserTab): string {
  if (tab.kind !== 'local' || !tab.localRoot) return '/index.html'
  const siteId = makeLocalSiteId(tab.localRoot.mountId, tab.localRoot.path)
  const project = browser.projects.find(p => p.siteId === siteId)
  if (project) return normalizeLocalEntryPage(project.entryPage)
  if (tab.localEntryPage) return normalizeLocalEntryPage(tab.localEntryPage)
  if (tab.localPage && isHtmlPath(tab.localPage)) return tab.localPage
  return '/index.html'
}

function applyHistoryEntry(tab: BrowserTab, entry: BrowserTabHistoryEntry): void {
  if (entry.kind === 'local' && entry.localRoot) {
    const sid = makeLocalSiteId(entry.localRoot.mountId, entry.localRoot.path)
    if (browser.isSiteResetting(sid)) {
      notify(t('apps.browser.siteDataResetBlocked'), { type: 'warning' })
      return
    }
  }
  tab.kind = entry.kind
  tab.url = entry.url
  tab.inputUrl = entry.url
  tab.title = entry.title
  tab.localRoot = entry.localRoot ? { ...entry.localRoot } : undefined
  tab.localPage = entry.localPage
  tab.localEntryPage = entry.kind === 'local'
    ? (entry.localEntryPage
        ? normalizeLocalEntryPage(entry.localEntryPage)
        : (entry.localPage && isHtmlPath(entry.localPage) ? entry.localPage : '/index.html'))
    : undefined
  tab.localQuery = entry.localQuery
  tab.localHash = entry.localHash
  tab.localMode = entry.localMode
  tab.suspended = false
  tab.lazy = false
  tab.pendingReload = false
  tab.hasUserActivity = false
  tab.isLoading = entry.kind !== 'home'
  tab.lastActiveAt = Date.now()
  tab.revision++
  browser.scheduleSessionSave()
}

function navigateTabToWeb(tab: BrowserTab, url: string): void {
  const title = (() => {
    try {
      return new URL(url).hostname || url
    } catch {
      return url
    }
  })()
  const entry: BrowserTabHistoryEntry = { kind: 'web', url, title }
  pushTabHistory(tab, entry)
  tab.kind = 'web'
  tab.url = url
  tab.inputUrl = url
  tab.title = title
  tab.localRoot = undefined
  tab.localPage = undefined
  tab.localEntryPage = undefined
  tab.localQuery = undefined
  tab.localHash = undefined
  tab.suspended = false
  tab.lazy = false
  tab.hasUserActivity = false
  tab.isLoading = true
  tab.lastActiveAt = Date.now()
  tab.revision++
  void browser.recordHistory({ url, title, kind: 'web' })
  browser.scheduleSessionSave()
}

function navigateTabToLocal(
  tab: BrowserTab,
  rootRef: FileRef,
  pagePath: string,
  query = '',
  hash = '',
  options: { mode?: VirtualSiteMode, liveReload?: boolean, entryPage?: string } = {}
): void {
  const normalizedRoot: FileRef = { mountId: rootRef.mountId, path: normalizeFsPath(rootRef.path) }
  const siteId = makeLocalSiteId(normalizedRoot.mountId, normalizedRoot.path)
  if (browser.isSiteResetting(siteId)) {
    notify(t('apps.browser.siteDataResetBlocked'), { type: 'warning' })
    return
  }
  const project = browser.projects.find(p => p.siteId === siteId)
  const cleanPage = pagePath.startsWith('/') ? pagePath : `/${pagePath}`
  const sameSite = tab.kind === 'local'
    && Boolean(tab.localRoot)
    && makeLocalSiteId(tab.localRoot!.mountId, tab.localRoot!.path) === siteId
  const mode = options.mode ?? project?.mode ?? (sameSite ? tab.localMode : undefined) ?? 'static'
  const entryPage = options.entryPage
    ? normalizeLocalEntryPage(options.entryPage)
    : project
      ? normalizeLocalEntryPage(project.entryPage)
      : (sameSite && tab.localEntryPage)
          ? normalizeLocalEntryPage(tab.localEntryPage)
          : (isHtmlPath(cleanPage) ? cleanPage : '/index.html')
  const liveReload = options.liveReload ?? project?.liveReload ?? tab.liveReload ?? true
  const url = formatVirtualLocalUrl(normalizedRoot, cleanPage, query, hash)
  const title = basenameFsPath(cleanPage) || basenameFsPath(normalizedRoot.path) || normalizedRoot.mountId

  const entry: BrowserTabHistoryEntry = {
    kind: 'local',
    url,
    title,
    localRoot: normalizedRoot,
    localPage: cleanPage,
    localEntryPage: entryPage,
    localQuery: query,
    localHash: hash,
    localMode: mode
  }
  pushTabHistory(tab, entry)
  tab.kind = 'local'
  tab.url = url
  tab.inputUrl = url
  tab.title = title
  tab.localRoot = normalizedRoot
  tab.localPage = cleanPage
  tab.localEntryPage = entryPage
  tab.localQuery = query
  tab.localHash = hash
  tab.localMode = mode
  tab.liveReload = liveReload
  tab.suspended = false
  tab.lazy = false
  tab.pendingReload = false
  tab.hasUserActivity = false
  tab.isLoading = true
  tab.lastActiveAt = Date.now()
  tab.revision++
  void browser.recordHistory({ url, title, kind: 'local' })
  void browser.touchProjectLaunch(siteId)
  browser.scheduleSessionSave()
}

async function handleAddressNavigate(raw: string): Promise<void> {
  const tab = activeTab.value
  if (!tab) return
  closeOverlays()

  const result = classifyAddressInput(raw, {
    currentLocalRoot: tab.kind === 'local' ? tab.localRoot : undefined,
    currentLocalPage: tab.kind === 'local' ? tab.localPage : undefined,
    searchEngine: browser.settings.searchEngine,
    customSearchUrl: browser.settings.customSearchUrl
  })
  if (result.kind === 'home') {
    const entry: BrowserTabHistoryEntry = { kind: 'home', url: '', title: '' }
    pushTabHistory(tab, entry)
    applyHistoryEntry(tab, entry)
    return
  }
  if (result.kind === 'intent') {
    await dispatchIntent({ action: 'open', items: [{ kind: 'url', url: result.url }] })
    return
  }
  if (result.kind === 'local') {
    navigateTabToLocal(tab, result.rootRef, result.pagePath, result.query, result.hash)
    return
  }
  if (result.kind === 'invalid') {
    notify(t('apps.browser.unsupportedPreview'), { type: 'warning' })
    return
  }
  if (result.kind === 'blocked-host-origin') {
    navigateTabToWeb(tab, result.url)
    return
  }
  navigateTabToWeb(tab, result.url)
}

function goBack(): void {
  const tab = activeTab.value
  if (!tab || !canGoBack.value) return
  tab.historyIndex--
  const entry = tab.history[tab.historyIndex]
  if (entry) applyHistoryEntry(tab, entry)
}

function goForward(): void {
  const tab = activeTab.value
  if (!tab || !canGoForward.value) return
  tab.historyIndex++
  const entry = tab.history[tab.historyIndex]
  if (entry) applyHistoryEntry(tab, entry)
}

function refreshTab(): void {
  const tab = activeTab.value
  if (!tab) return
  if (tab.kind === 'home') return
  tab.suspended = false
  tab.lazy = false
  tab.pendingReload = false
  tab.isLoading = true
  tab.revision++
}

function goHome(): void {
  const tab = activeTab.value
  if (!tab) return
  closeOverlays()
  if (browser.settings.homeMode === 'custom' && browser.settings.homeUrl) {
    navigateTabToWeb(tab, browser.settings.homeUrl)
    return
  }
  const entry: BrowserTabHistoryEntry = { kind: 'home', url: '', title: '' }
  pushTabHistory(tab, entry)
  applyHistoryEntry(tab, entry)
}

async function copyCurrentUrl(explicitUrl?: string): Promise<void> {
  const url = explicitUrl ?? activeTab.value?.url ?? ''
  if (!url) return
  try {
    await navigator.clipboard?.writeText(url)
    notify(t('apps.browser.urlCopied'), { type: 'info' })
  } catch {
    // クリップボード非対応時は無視
  }
}

async function toggleBookmark(): Promise<void> {
  const tab = activeTab.value
  if (!tab || tab.kind === 'home' || !tab.url) return
  await browser.toggleBookmark({
    url: tab.url,
    title: tab.title || tab.url,
    kind: tab.kind === 'local' ? 'local' : 'web'
  })
}

async function openLocalFile(): Promise<void> {
  const ref = await fileDialog.openFile({
    title: t('apps.browser.homeOpenLocalFile'),
    formats: [{ id: 'html', label: 'HTML', extensions: ['html', 'htm'] }]
  })
  if (!ref) return
  const rootRef: FileRef = { mountId: ref.mountId, path: dirnameFsPath(ref.path) }
  const pagePath = `/${basenameFsPath(ref.path)}`
  openOrNavigateLocal(rootRef, pagePath)
}

async function openLocalDirectory(dirRef: FileRef, inNewTab = false): Promise<void> {
  const normalizedDir: FileRef = { mountId: dirRef.mountId, path: normalizeFsPath(dirRef.path) }
  const siteId = makeLocalSiteId(normalizedDir.mountId, normalizedDir.path)
  if (browser.isSiteResetting(siteId)) {
    notify(t('apps.browser.siteDataResetBlocked'), { type: 'warning' })
    return
  }

  let entryPage = '/index.html'
  const existingProject = browser.projects.find(p => p.siteId === siteId)
  if (existingProject) {
    entryPage = existingProject.entryPage
  } else {
    try {
      const entries = await fs.listDirectory(normalizedDir)
      const files = entries.filter(e => e.kind === 'file')
      const indexFile = files.find(f => /^index\.html?$/i.test(f.name))
      if (indexFile) {
        entryPage = `/${indexFile.name}`
      } else {
        const htmlFiles = files.filter(f => /\.html?$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name))
        if (htmlFiles.length === 1) {
          entryPage = `/${htmlFiles[0]!.name}`
        } else if (htmlFiles.length > 1) {
          const picked = await dialog.choose({
            title: t('apps.browser.pickStartPageTitle'),
            description: t('apps.browser.pickStartPageDesc'),
            choices: htmlFiles.map(f => ({
              id: `/${f.name}`,
              label: f.name
            }))
          })
          if (!picked) return
          entryPage = picked
        } else {
          notify(t('apps.browser.noHtmlInFolder'), { type: 'warning' })
        }
      }
    } catch {
      // 権限未許可等で一覧できない場合はそのまま /index.html を開き、フレーム側で再許可 UI を出す
    }
  }

  if (inNewTab) {
    const project = browser.projects.find(p => p.siteId === siteId)
    const tab = createLocalTab({
      rootRef: normalizedDir,
      pagePath: entryPage,
      entryPage,
      mode: project?.mode ?? 'static',
      liveReload: project?.liveReload ?? true
    })
    insertTab(tab)
    void browser.recordHistory({ url: tab.url, title: tab.title, kind: 'local' })
    void browser.touchProjectLaunch(siteId)
  } else {
    openOrNavigateLocal(normalizedDir, entryPage, undefined, undefined, entryPage)
  }
}

async function openLocalFolder(): Promise<void> {
  const dir = await fileDialog.openDirectory({
    title: t('apps.browser.homeOpenLocalFolder')
  })
  if (!dir) return
  await openLocalDirectory(dir)
}

function openOrNavigateLocal(
  rootRef: FileRef,
  pagePath: string,
  mode?: VirtualSiteMode,
  liveReload?: boolean,
  entryPage?: string
): void {
  closeOverlays()
  const tab = activeTab.value
  if (tab && tab.kind === 'home') {
    navigateTabToLocal(tab, rootRef, pagePath, '', '', { mode, liveReload, entryPage })
    return
  }
  const siteId = makeLocalSiteId(rootRef.mountId, rootRef.path)
  if (browser.isSiteResetting(siteId)) {
    notify(t('apps.browser.siteDataResetBlocked'), { type: 'warning' })
    return
  }
  const project = browser.projects.find(p => p.siteId === siteId)
  const resolvedEntry = entryPage
    ? normalizeLocalEntryPage(entryPage)
    : project
      ? normalizeLocalEntryPage(project.entryPage)
      : (isHtmlPath(pagePath) ? pagePath : '/index.html')
  const created = createLocalTab({
    rootRef,
    pagePath,
    entryPage: resolvedEntry,
    mode: mode ?? project?.mode ?? 'static',
    liveReload: liveReload ?? project?.liveReload ?? true
  })
  insertTab(created)
  void browser.recordHistory({ url: created.url, title: created.title, kind: 'local' })
  void browser.touchProjectLaunch(siteId)
}

function openProject(project: LocalProject): void {
  openOrNavigateLocal(project.rootRef, project.entryPage, project.mode, project.liveReload, project.entryPage)
}

async function handleChangeLocalRoot(): Promise<void> {
  const tab = activeTab.value
  if (!tab || tab.kind !== 'local' || !tab.localRoot) return
  const picked = await fileDialog.openDirectory({
    title: t('apps.browser.changeRootFolder'),
    initialDirectory: tab.localRoot
  })
  if (!picked) return
  const normalizedPicked: FileRef = { mountId: picked.mountId, path: normalizeFsPath(picked.path) }
  // 現在のページが新しいルート配下に収まる場合は相対パスを維持、そうでなければ /index.html
  let nextPage = '/index.html'
  if (normalizedPicked.mountId === tab.localRoot.mountId && tab.localPage) {
    const currentAbs = normalizeFsPath(`${tab.localRoot.path === '/' ? '' : tab.localRoot.path}${tab.localPage}`)
    if (isPathWithinRoot(normalizedPicked.path, currentAbs)) {
      const rel = normalizedPicked.path === '/' ? currentAbs : currentAbs.slice(normalizedPicked.path.length)
      if (rel && rel.startsWith('/')) nextPage = rel
    }
  }
  navigateTabToLocal(tab, normalizedPicked, nextPage)
}

function handleChangeLocalMode(mode: VirtualSiteMode): void {
  const tab = activeTab.value
  if (!tab || tab.kind !== 'local') return
  tab.localMode = mode
  const cur = tab.history[tab.historyIndex]
  if (cur) cur.localMode = mode
  tab.revision++
  browser.scheduleSessionSave()
}

function handleToggleLiveReload(enabled: boolean): void {
  const tab = activeTab.value
  if (!tab || tab.kind !== 'local') return
  tab.liveReload = enabled
  if (!enabled) tab.pendingReload = false
  browser.scheduleSessionSave()
}

function onLocalTitle(tab: BrowserTab, title: string): void {
  if (!title) return
  tab.title = title
  const cur = tab.history[tab.historyIndex]
  if (cur) cur.title = title
  browser.scheduleSessionSave()
}

function onLocalNavigate(tab: BrowserTab, payload: { path: string, query: string, hash: string }): void {
  if (!tab.localRoot) return
  navigateTabToLocal(tab, tab.localRoot, payload.path, payload.query, payload.hash)
}

function onLocalHistoryChange(tab: BrowserTab, payload: { mode: 'push' | 'replace', path: string, query: string, hash: string }): void {
  if (!tab.localRoot) return
  const cleanPage = payload.path.startsWith('/') ? payload.path : `/${payload.path}`
  const url = formatVirtualLocalUrl(tab.localRoot, cleanPage, payload.query, payload.hash)
  const entryPage = resolveTabEntryPage(tab)
  const entry: BrowserTabHistoryEntry = {
    kind: 'local',
    url,
    title: tab.title,
    localRoot: { ...tab.localRoot },
    localPage: cleanPage,
    localEntryPage: entryPage,
    localQuery: payload.query,
    localHash: payload.hash,
    localMode: tab.localMode
  }
  if (payload.mode === 'replace') {
    tab.history[tab.historyIndex] = entry
  } else {
    pushTabHistory(tab, entry)
  }
  tab.url = url
  tab.inputUrl = url
  tab.localPage = cleanPage
  tab.localEntryPage = entryPage
  tab.localQuery = payload.query
  tab.localHash = payload.hash
  void browser.recordHistory({ url, title: tab.title, kind: 'local' })
  browser.scheduleSessionSave()
}

function onLocalNavigateExternal(url: string): void {
  insertTab(createWebTab(url))
  void browser.recordHistory({ url, title: url, kind: 'web' })
}

async function downloadCurrentResource(): Promise<void> {
  const tab = activeTab.value
  if (!tab || tab.kind === 'home' || !tab.url) return
  showDownloads.value = true
  showSettings.value = false
  showSiteInfo.value = false
  await browser.startDownload({ url: tab.url })
}

function openWebAppDialogForCurrent(): void {
  if (!activeTab.value || activeTab.value.kind === 'home') return
  closeOverlays()
  editingWebApp.value = null
  showWebAppDialog.value = true
}

function openWebAppDialogForRecord(record: WebAppRecord): void {
  closeOverlays()
  editingWebApp.value = record
  showWebAppDialog.value = true
}

function toggleOverlay(which: 'siteInfo' | 'downloads' | 'settings'): void {
  const nextSiteInfo = which === 'siteInfo' ? !showSiteInfo.value : false
  const nextDownloads = which === 'downloads' ? !showDownloads.value : false
  const nextSettings = which === 'settings' ? !showSettings.value : false
  showSiteInfo.value = nextSiteInfo
  showDownloads.value = nextDownloads
  showSettings.value = nextSettings
  showWebAppDialog.value = false
  editingWebApp.value = null
}

// ウィンドウ復帰またはアクティブタブ切替時に保留中のライブリロード／遅延タブを反映
watch([isWindowVisible, activeTabId], ([visible, currentId]) => {
  if (!visible || !currentId) return
  const tab = tabs.value.find(item => item.id === currentId)
  if (!tab) return
  if (tab.lazy || tab.suspended) {
    browser.unsuspendTab(windowId, tab.id)
  } else if (tab.pendingReload) {
    tab.pendingReload = false
    tab.revision++
  }
})

// キーボードショートカット（フォーカス中ウィンドウのみ）
function onKeyDown(e: KeyboardEvent): void {
  if (desktop.focusedWindowId !== windowId) return
  const mod = e.metaKey || e.ctrlKey
  if (mod && !e.shiftKey && e.key.toLowerCase() === 't') {
    e.preventDefault()
    addTab()
  } else if (mod && e.shiftKey && e.key.toLowerCase() === 't') {
    e.preventDefault()
    reopenClosedTab()
  } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'w') {
    if (activeTab.value) {
      e.preventDefault()
      closeTab(activeTab.value.id)
    }
  } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'l') {
    e.preventDefault()
    addressBarRef.value?.focusAddress?.()
  } else if ((mod && !e.shiftKey && e.key.toLowerCase() === 'r') || e.key === 'F5') {
    e.preventDefault()
    refreshTab()
  } else if (e.key === 'F12' || (mod && e.shiftKey && e.key.toLowerCase() === 'i')) {
    e.preventDefault()
    showDevTools.value = !showDevTools.value
  } else if (e.altKey && e.key === 'ArrowLeft') {
    e.preventDefault()
    goBack()
  } else if (e.altKey && e.key === 'ArrowRight') {
    e.preventDefault()
    goForward()
  }
}

// 終了ガード（最後のウィンドウでの進行中ダウンロード、またはアクティブ編集セッションを保護）
useWindowCloseGuard(windowId, async () => {
  const isLastBrowserWindow = browser.getBrowserWindowIds().length <= 1
  if (isLastBrowserWindow && browser.hasActiveDownloads()) {
    const ok = await dialog.confirm({
      title: t('apps.browser.closeGuardDownloadsTitle'),
      description: t('apps.browser.closeGuardDownloadsDesc'),
      destructive: true
    })
    if (!ok) return false
  }
  const hasActiveLocalInput = tabs.value.some(tab => tab.kind === 'local' && tab.hasUserActivity && !tab.suspended)
  if (hasActiveLocalInput) {
    const ok = await dialog.confirm({
      title: t('apps.browser.closeGuardActivityTitle'),
      description: t('apps.browser.closeGuardActivityDesc'),
      destructive: true
    })
    if (!ok) return false
  }
  return true
})

let intentReceived = false

useAppIntent(windowId, async ({ action, items }, signal) => {
  intentReceived = true
  closeOverlays()
  await browser.initialize()
  for (const item of items) {
    signal.throwIfAborted()
    if (item.kind === 'url') {
      const parsedLocal = parseVirtualLocalUrl(item.url)
      if (parsedLocal) {
        const sid = makeLocalSiteId(parsedLocal.rootRef.mountId, parsedLocal.rootRef.path)
        if (browser.isSiteResetting(sid)) {
          notify(t('apps.browser.siteDataResetBlocked'), { type: 'warning' })
          continue
        }
        const project = browser.projects.find(p => p.siteId === sid)
        const tab = createLocalTab({
          rootRef: parsedLocal.rootRef,
          pagePath: parsedLocal.pagePath,
          query: parsedLocal.query,
          hash: parsedLocal.hash,
          mode: project?.mode ?? 'static',
          liveReload: project?.liveReload ?? true
        })
        insertTab(tab)
        void browser.recordHistory({ url: tab.url, title: tab.title, kind: 'local' })
        continue
      }
      try {
        const url = new URL(item.url)
        if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Unsupported URL')
        const tab = createWebTab(url.href)
        insertTab(tab)
        void browser.recordHistory({ url: url.href, title: tab.title, kind: 'web' })
      } catch {
        notify(t('apps.browser.unsupportedPreview'), { type: 'warning' })
      }
    } else if (item.kind === 'file') {
      const match = resolveCandidates(action, item).some(candidate => candidate.app.id === 'browser' && candidate.specificity > 0)
      if (!match) {
        notify(t('apps.browser.unsupportedPreview'), { type: 'warning' })
        continue
      }
      const rootRef: FileRef = { mountId: item.ref.mountId, path: dirnameFsPath(item.ref.path) }
      const pagePath = `/${basenameFsPath(item.ref.path)}`
      const sid = makeLocalSiteId(rootRef.mountId, rootRef.path)
      if (browser.isSiteResetting(sid)) {
        notify(t('apps.browser.siteDataResetBlocked'), { type: 'warning' })
        continue
      }
      const project = browser.projects.find(p => p.siteId === sid)
      const tab = createLocalTab({
        rootRef,
        pagePath,
        mode: project?.mode ?? 'static',
        liveReload: project?.liveReload ?? true
      })
      insertTab(tab)
      void browser.recordHistory({ url: tab.url, title: tab.title, kind: 'local' })
      void browser.touchProjectLaunch(sid)
    } else if (item.kind === 'directory') {
      await openLocalDirectory(item.ref, true)
    }
  }
  if (bucket.value.tabs.length === 0) {
    const home = createHomeTab()
    bucket.value.tabs.push(home)
    activeTabId.value = home.id
  }
})

onMounted(async () => {
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown)
  }
  await browser.initialize()
  // 初回通常起動時のみセッション復元を適用（Intent 起動・分離ウィンドウ・明示引数起動は上書きしない）
  if (
    !hasPreexistingBucket
    && !openedWithExplicitArgs
    && !intentReceived
    && bucket.value.tabs.length === 1
    && bucket.value.tabs[0]?.kind === 'home'
  ) {
    const restored = browser.restorePreviousSessionForWindow(windowId)
    if (restored && restored.length > 0) {
      bucket.value.tabs = restored
      const restoredActive = restored.find(tab => !tab.lazy) ?? restored[0]!
      activeTabId.value = restoredActive.id
    } else if (browser.settings.homeMode === 'custom' && browser.settings.homeUrl) {
      navigateTabToWeb(bucket.value.tabs[0], browser.settings.homeUrl)
    }
  }
})

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onKeyDown)
  }
  browser.unregisterWindowBucket(windowId)
})
</script>

<template>
  <div class="browser-app">
    <BrowserTabBar
      :window-id="windowId"
      :tabs="tabs"
      :active-tab-id="activeTabId"
      @select="selectTab"
      @add="addTab"
      @close="closeTab"
      @reopen-closed="reopenClosedTab"
    />

    <BrowserAddressBar
      v-if="activeTab"
      ref="addressBarRef"
      :tab="activeTab"
      :can-go-back="canGoBack"
      :can-go-forward="canGoForward"
      :is-bookmarked="isBookmarked"
      :show-dev-tools="showDevTools"
      :show-settings="showSettings"
      :show-site-info="showSiteInfo"
      :show-downloads="showDownloads"
      :active-downloads-count="activeDownloadsCount"
      :is-registered-web-app="isRegisteredWebApp"
      @back="goBack"
      @forward="goForward"
      @refresh="refreshTab"
      @home="goHome"
      @navigate="handleAddressNavigate"
      @copy-url="copyCurrentUrl()"
      @toggle-bookmark="toggleBookmark"
      @toggle-site-info="toggleOverlay('siteInfo')"
      @toggle-dev-tools="showDevTools = !showDevTools"
      @toggle-downloads="toggleOverlay('downloads')"
      @toggle-settings="toggleOverlay('settings')"
      @open-web-app-dialog="openWebAppDialogForCurrent"
      @open-local-file="openLocalFile"
      @open-local-folder="openLocalFolder"
      @download-current="downloadCurrentResource"
    />

    <div class="workspace-area">
      <!-- ページ表示エリア（非アクティブタブも v-show で状態保持、lazy / suspended はリソース解放） -->
      <div class="viewport-area">
        <template
          v-for="tab in tabs"
          :key="tab.id"
        >
          <div
            v-show="tab.id === activeTabId"
            class="tab-pane"
          >
            <BrowserHome
              v-if="tab.kind === 'home'"
              @navigate="handleAddressNavigate"
              @open-local-file="openLocalFile"
              @open-local-folder="openLocalFolder"
              @open-project="openProject"
            />
            <BrowserLocalFrame
              v-else-if="tab.kind === 'local' && tab.localRoot"
              :window-id="windowId"
              :tab-id="tab.id"
              :root-ref="tab.localRoot"
              :page-path="tab.localPage || '/index.html'"
              :entry-page="resolveTabEntryPage(tab)"
              :query="tab.localQuery"
              :hash="tab.localHash"
              :mode="tab.localMode || 'static'"
              :revision="tab.revision"
              :visible="isWindowVisible && tab.id === activeTabId"
              :suspended="tab.suspended"
              :lazy="tab.lazy"
              :device-width="tab.id === activeTabId && showDevTools ? deviceWidth : null"
              :device-height="tab.id === activeTabId && showDevTools ? deviceHeight : null"
              @title="onLocalTitle(tab, $event)"
              @navigate-local="onLocalNavigate(tab, $event)"
              @navigate-external="onLocalNavigateExternal"
              @history-change="onLocalHistoryChange(tab, $event)"
              @loading-change="tab.isLoading = $event"
              @activity="tab.hasUserActivity = $event"
              @resume="browser.unsuspendTab(windowId, tab.id)"
            />
            <BrowserExternalFrame
              v-else-if="tab.kind === 'web'"
              :url="tab.url"
              :title="tab.title"
              :revision="tab.revision"
              :suspended="tab.suspended"
              :lazy="tab.lazy"
              @loaded="tab.isLoading = false"
              @retry="refreshTab"
              @copy-url="copyCurrentUrl"
              @resume="browser.unsuspendTab(windowId, tab.id)"
            />
          </div>
        </template>

        <!-- オーバーレイパネル（サイト情報 / ダウンロード / 設定 / Web アプリ登録） -->
        <div
          v-if="showSiteInfo && activeTab && activeTab.kind !== 'home'"
          class="overlay-drawer overlay-left"
        >
          <BrowserSiteInfoPopover
            :window-id="windowId"
            :tab="activeTab"
            @close="showSiteInfo = false"
            @change-root="handleChangeLocalRoot"
            @change-mode="handleChangeLocalMode"
            @toggle-live-reload="handleToggleLiveReload"
          />
        </div>

        <div
          v-if="showDownloads"
          class="overlay-drawer overlay-right"
        >
          <BrowserDownloads
            :window-id="windowId"
            @close="showDownloads = false"
          />
        </div>

        <div
          v-if="showSettings"
          class="overlay-drawer overlay-right overlay-wide"
        >
          <BrowserSettingsPanel
            :window-id="windowId"
            @close="showSettings = false"
            @open-url="handleAddressNavigate"
            @open-project="openProject"
            @edit-web-app="openWebAppDialogForRecord"
          />
        </div>

        <div
          v-if="showWebAppDialog"
          class="overlay-modal-backdrop"
          @click.self="showWebAppDialog = false"
        >
          <BrowserWebAppDialog
            :tab="editingWebApp ? undefined : activeTab"
            :editing-record="editingWebApp"
            @close="showWebAppDialog = false; editingWebApp = null"
            @saved="showWebAppDialog = false; editingWebApp = null"
          />
        </div>
      </div>

      <!-- DevTools（デスクトップでは下部リサイズドック、狭いウィンドウでは全面パネル） -->
      <BrowserDevTools
        v-if="showDevTools && activeTab"
        :window-id="windowId"
        :tab="activeTab"
        :device-width="deviceWidth"
        :device-height="deviceHeight"
        class="devtools-dock"
        @close="showDevTools = false"
        @update:device-width="deviceWidth = $event"
        @update:device-height="deviceHeight = $event"
      />
    </div>
  </div>
</template>

<style lang="scss" scoped>
.browser-app {
  container-type: inline-size;
  container-name: browser;
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  background: var(--ui-bg);
}

.workspace-area {
  position: relative;
  flex: 1 1 0%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.viewport-area {
  position: relative;
  flex: 1 1 0%;
  min-height: 0;
  overflow: hidden;
}

.tab-pane {
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.overlay-drawer {
  position: absolute;
  top: 0;
  bottom: 0;
  z-index: 25;
  width: min(360px, 100%);
  background: var(--ui-bg-elevated);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.25);
  display: flex;
  flex-direction: column;
  overflow: hidden;

  &.overlay-left {
    left: 0;
    border-right: 1px solid var(--ui-border);
  }

  &.overlay-right {
    right: 0;
    border-left: 1px solid var(--ui-border);
  }

  &.overlay-wide {
    width: min(460px, 100%);
  }
}

.overlay-modal-backdrop {
  position: absolute;
  inset: 0;
  z-index: 35;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.75rem;
}

.devtools-dock {
  flex-shrink: 0;
}

@container browser (max-width: 520px) {
  .overlay-drawer {
    inset: 0;
    width: 100% !important;
    border-left: none !important;
    border-right: none !important;
  }

  .devtools-dock {
    position: absolute;
    inset: 0;
    z-index: 30;
    height: 100% !important;
  }
}
</style>

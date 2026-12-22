import type { FileRef } from '#layers/txunos-core/app/utils/filesystem-types'
import type { VirtualSiteMode } from './runtime'
import type { SiteId } from './site'

/** タブの種別。 */
export type BrowserTabKind = 'home' | 'web' | 'local'

/** タブ内 戻る／進む 履歴の 1 項目。 */
export interface BrowserTabHistoryEntry {
  kind: BrowserTabKind
  url: string
  title: string
  localRoot?: FileRef
  localPage?: string
  /** SPA フォールバック用のサイトエントリー HTML（現在表示ページ `localPage` と独立保持）。 */
  localEntryPage?: string
  localQuery?: string
  localHash?: string
  localMode?: VirtualSiteMode
}

/** Browser ウィンドウ内の 1 タブ状態。 */
export interface BrowserTab {
  id: string
  kind: BrowserTabKind
  url: string
  inputUrl: string
  title: string
  pinned: boolean
  isLoading: boolean
  suspended: boolean
  /** セッション復元直後の非アクティブタブは true（初回表示時にロードする）。 */
  lazy: boolean
  /** ローカルサイト内で編集・再生の可能性がある場合 true（自動休止保護）。 */
  hasUserActivity: boolean
  lastActiveAt: number
  history: BrowserTabHistoryEntry[]
  historyIndex: number
  localRoot?: FileRef
  localPage?: string
  /** SPA フォールバック用のサイトエントリー HTML（現在表示ページ `localPage` と独立保持）。 */
  localEntryPage?: string
  localQuery?: string
  localHash?: string
  localMode?: VirtualSiteMode
  liveReload?: boolean
  pendingReload?: boolean
  fallbackSingleHtml?: boolean
  fallbackReason?: string
  revision: number
}

/** 既存 Browser 互換のブックマーク型。 */
export interface Bookmark {
  url: string
  title: string
  kind?: 'web' | 'local'
  siteId?: SiteId
  addedAt?: number
}

/** 閲覧履歴の 1 項目（独立 Web アプリの履歴とは分離）。 */
export interface BrowsingHistoryEntry {
  id: string
  kind: 'web' | 'local'
  url: string
  title: string
  siteId?: SiteId
  visitedAt: number
}

/** 検索エンジン ID。 */
export type SearchEngineId = 'duckduckgo' | 'google' | 'bing' | 'brave' | 'custom'

/** 既存 Browser 設定と後方互換を持つ Browser 設定型。 */
export interface BrowserSettings {
  homeUrl: string
  homeMode: 'integrated' | 'custom'
  searchEngine: SearchEngineId
  customSearchUrl: string
  restoreSession: boolean
  /** 0 は自動休止無効。正の分数は長時間非表示タブを自動休止。 */
  autoSuspendMinutes: number
  defaultDownloadDir: FileRef
  preferSingleHtmlFallback: boolean
}

/** ダウンロード履歴・進行状況レコード。 */
export interface DownloadRecord {
  id: string
  url: string
  filename: string
  targetRef: FileRef
  status: 'in-progress' | 'completed' | 'cancelled' | 'failed'
  receivedBytes: number
  totalBytes?: number
  startedAt: number
  completedAt?: number
  error?: string
}

/** 永続化用のタブスナップショット（ランタイム一時状態を除外）。 */
export interface PersistedBrowserTab {
  id: string
  kind: BrowserTabKind
  url: string
  title: string
  pinned: boolean
  history: BrowserTabHistoryEntry[]
  historyIndex: number
  localRoot?: FileRef
  localPage?: string
  localEntryPage?: string
  localQuery?: string
  localHash?: string
  localMode?: VirtualSiteMode
  liveReload?: boolean
}

/** ウィンドウ単位の永続セッション。 */
export interface PersistedBrowserWindow {
  windowId: string
  activeTabId: string
  tabs: PersistedBrowserTab[]
}

/** 永続化される Browser 全体セッション。 */
export interface PersistedBrowserSession {
  version: 1
  windows: PersistedBrowserWindow[]
  updatedAt: number
}

import type { FileRef } from '#layers/txunos-core/app/utils/filesystem-types'
import type { VirtualSiteMode } from './runtime'

/** サイトの種別。 */
export type SiteKind = 'local' | 'external'

/**
 * サイト識別子。
 * - ローカルサイト: `local:<mountId>:<normalizedRootPath>`
 * - 外部サイト: `origin:<origin>`
 */
export type SiteId = string

/** UI 上で区別する 4 状態の権限表現。 */
export type PermissionDisplayState = 'allowed' | 'blocked' | 'unavailable' | 'host-required'

/** サイト単位の権限設定（プロジェクト登録の有無とは独立して保持する）。 */
export interface SitePermissions {
  siteId: SiteId
  kind: SiteKind
  javascript: boolean
  localFetch: boolean
  /** 外部通信を明示許可する完全オリジン一覧（例: `https://api.example.com`）。 */
  allowedOrigins: string[]
  camera: 'allow' | 'block'
  microphone: 'allow' | 'block'
  updatedAt: number
}

/** 任意登録のローカル Web プロジェクト。 */
export interface LocalProject {
  id: string
  name: string
  siteId: SiteId
  rootRef: FileRef
  entryPage: string
  mode: VirtualSiteMode
  liveReload: boolean
  lastLaunchedAt: number
  createdAt: number
}

/**
 * TxunOS 内部の独立 Web アプリ登録レコード。
 * タスクバーのピン留め状態は `@txun/core` の `desktop.pinnedAppIds` を正本とし、ここへ二重保持しない。
 */
export interface WebAppRecord {
  id: string
  siteId: SiteId
  kind: SiteKind
  name: string
  description: string
  icon: string
  iconUrl?: string
  themeColor?: string
  /** 外部サイトは完全 URL、ローカルサイトはルート相対開始ページ（例: `/index.html`）。 */
  startUrl: string
  /** 外部サイトはオリジン＋パス接頭辞、ローカルサイトはルート相対接頭辞（例: `/`）。 */
  scope: string
  rootRef?: FileRef
  mode?: VirtualSiteMode
  createdAt: number
  updatedAt: number
}

/** DevTools Console エントリー。 */
export interface DevToolsConsoleEntry {
  id: string
  level: 'log' | 'info' | 'warn' | 'error' | 'debug'
  text: string
  timestamp: number
}

/** DevTools Network エントリー。 */
export interface DevToolsNetworkEntry {
  id: string
  url: string
  method: string
  status: number | 'blocked' | 'error'
  durationMs: number
  resourceType: string
  error?: string
  timestamp: number
}

/** DevTools Device レスポンシブプレビューのプリセット。 */
export interface DevToolsDevicePreset {
  id: string
  label: string
  width: number | null
  height: number | null
}

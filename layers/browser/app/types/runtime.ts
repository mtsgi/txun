import type { FileRef } from '#layers/txunos-core/app/utils/filesystem-types'

/** ローカルサイトの配信モード。 */
export type VirtualSiteMode = 'static' | 'spa'

/** ローカルサイト内の `window.txun.location` が公開する仮想ロケーション情報。 */
export interface TxunLocationInfo {
  /** 仮想サイトアドレス（例: `txun://local/txunos-default/sites/demo/~/index.html?q=1#top`）。 */
  readonly virtualUrl: string
  /** サイトルート基準の正規化パス（例: `/index.html` または `/users/42`）。 */
  readonly pathname: string
  /** クエリ文字列（先頭 `?` を含む。未指定時は空文字列）。 */
  readonly search: string
  /** フラグメント（先頭 `#` を含む。未指定時は空文字列）。 */
  readonly hash: string
  /** 正規化済みサイト識別子（例: `local:txunos-default:/sites/demo`）。 */
  readonly siteId: string
  /** 仮想オリジン相当の識別用 URL（`pathname + search + hash`）。 */
  readonly href: string
}

/** サイト単位に隔離された永続データブリッジ（`window.txun.storage`）。 */
export interface TxunStorageBridge {
  /** 指定キーの値を取得する。存在しない場合は `null`。 */
  getItem: (key: string) => Promise<string | null>
  /** 指定キーに文字列を保存する。容量・権限・セッション検証に失敗すると拒否される。 */
  setItem: (key: string, value: string) => Promise<void>
  /** 指定キーを削除する。 */
  removeItem: (key: string) => Promise<void>
  /** このサイトに紐づく永続データをすべて削除する。 */
  clear: () => Promise<void>
  /** 保存済みの全キー一覧を返す。 */
  keys: () => Promise<string[]>
  /** このサイトの論理使用量（バイト）を返す。 */
  usage: () => Promise<number>
}

/** `window.txun.files.pickFiles()` で利用者が明示選択したファイルのスナップショット。 */
export interface TxunPickedFile {
  readonly name: string
  readonly type: string
  readonly size: number
  readonly lastModified: number
  readonly bytes: Uint8Array
  text: () => string
  arrayBuffer: () => ArrayBuffer
}

/** ローカルサイトからファイル選択ダイアログを開く際のオプション。 */
export interface TxunPickFilesOptions {
  multiple?: boolean
  extensions?: string[]
  title?: string
}

/** ローカルサイトからファイル保存ダイアログを開く際のオプション。 */
export interface TxunSaveFileOptions {
  suggestedName?: string
  content: string | Uint8Array | ArrayBuffer
  mimeType?: string
  extensions?: string[]
  title?: string
}

/** ファイル保存ブリッジの結果。キャンセル時は `saved: false`。 */
export interface TxunSaveFileResult {
  readonly saved: boolean
  readonly name?: string
  readonly bytes?: number
}

/** Core の共通ファイルダイアログ経由で明示的なファイル選択・保存を行うブリッジ（`window.txun.files`）。 */
export interface TxunFilesBridge {
  /** 利用者の操作で 1 件以上のファイルを選択して読み取る。キャンセル時は空配列。 */
  pickFiles: (options?: TxunPickFilesOptions) => Promise<TxunPickedFile[]>
  /** 利用者の操作で保存先を選択してファイルを書き込む。 */
  saveFile: (options: TxunSaveFileOptions) => Promise<TxunSaveFileResult>
}

/** ローカルサイトのサンドボックス内に公開される専用ブリッジ（`window.txun`）。 */
export interface TxunRuntimeApi {
  readonly version: '1'
  readonly location: TxunLocationInfo
  readonly storage: TxunStorageBridge
  readonly files: TxunFilesBridge
}

/** 仮想 HTTP エンジンへの要求。 */
export interface VirtualHttpRequest {
  sessionId: string
  method: string
  rawPath: string
  basePath?: string
  isNavigation?: boolean
}

/** 仮想 HTTP エンジンの応答。 */
export interface VirtualHttpResponse {
  status: number
  statusText: string
  headers: Record<string, string>
  body: Uint8Array
  resolvedPath?: string
  mime: string
  isFallbackHtml?: boolean
  errorCode?: 'FORBIDDEN' | 'NOT_FOUND' | 'PERMISSION_DENIED' | 'SESSION_INVALID' | 'UNAVAILABLE' | 'TOO_LARGE'
}

/** 仮想配信セッションの設定。 */
export interface VirtualSessionConfig {
  sessionId: string
  siteId: string
  rootRef: FileRef
  entryPage: string
  mode: VirtualSiteMode
  permissionGeneration: number
}

/** サンドボックス内から親側へ送られる認証付き RPC 要求。 */
export interface SandboxRpcRequest {
  id: number
  sessionId: string
  generation: number
  method:
    | 'fetch'
    | 'asset'
    | 'module'
    | 'storage.getItem'
    | 'storage.setItem'
    | 'storage.removeItem'
    | 'storage.clear'
    | 'storage.keys'
    | 'storage.usage'
    | 'files.pick'
    | 'files.save'
  params: Record<string, unknown>
}

/** 親側からサンドボックス内へ返却する RPC 応答。 */
export interface SandboxRpcResponse {
  id: number
  ok: boolean
  result?: unknown
  error?: string
  errorName?: string
}

/** サンドボックス内から親側へ送られる一方向通知・DevTools テレメトリ。 */
export type SandboxEventMessage
  = | { kind: 'ready', sessionId: string, generation: number, title?: string }
    | { kind: 'title', sessionId: string, generation: number, title: string }
    | { kind: 'navigate-local', sessionId: string, generation: number, path: string, query: string, hash: string }
    | { kind: 'navigate-external', sessionId: string, generation: number, url: string }
    | { kind: 'history', sessionId: string, generation: number, mode: 'push' | 'replace', path: string, query: string, hash: string }
    | { kind: 'activity', sessionId: string, generation: number, active: boolean }
    | { kind: 'console', sessionId: string, generation: number, level: 'log' | 'info' | 'warn' | 'error' | 'debug', text: string, timestamp: number }
    | { kind: 'network', sessionId: string, generation: number, url: string, method: string, status: number | 'blocked' | 'error', durationMs: number, resourceType: string, error?: string, timestamp: number }

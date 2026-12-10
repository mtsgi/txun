/** ドライブをまたいでも操作先を一意に識別できる絶対パス。 */
export interface FileRef {
  mountId: string
  path: string
}

/** ブラウザが報告する外部ハンドルの権限。 */
export type FileSystemPermissionState = 'granted' | 'prompt' | 'denied' | 'unknown'

/** ファイルシステムで区別するエラー。 */
export type FileSystemErrorCode
  = | 'UNSUPPORTED' | 'NO_MOUNT' | 'AMBIGUOUS_MOUNT' | 'UNAVAILABLE' | 'INVALID_PATH' | 'NOT_FOUND'
    | 'NOT_DIRECTORY' | 'NOT_FILE' | 'PERMISSION_DENIED' | 'ALREADY_EXISTS'
    | 'TYPE_CONFLICT' | 'QUOTA_EXCEEDED' | 'INITIALIZATION_FAILED' | 'WRITE_FAILED'
    | 'CANCELLED' | 'FILE_CHANGED' | 'UNKNOWN'

/** ドライブの保存先、表示名、利用可能状態。 */
export interface FileSystemMount {
  id: string
  name: string
  kind: 'internal' | 'external'
  permission: FileSystemPermissionState
  available: boolean
  createdAt: number
  updatedAt: number
}

/** ディレクトリ一覧に返すファイルまたはフォルダ。 */
export interface FileSystemEntry extends FileRef {
  name: string
  kind: 'file' | 'directory'
  mime?: string
  size?: number
  lastModified?: number
}

/** ファイルとドライブの変更通知。移動・改名には変更前の参照も含む。 */
export type FileSystemChange
  = | { kind: 'create' | 'update' | 'delete', target: FileRef, writeId?: string }
    | { kind: 'move' | 'rename', source: FileRef, target: FileRef }
    | { kind: 'mount-add' | 'mount-rename' | 'mount-remove' | 'mount-availability', mountId: string }

/** データ転送の衝突ポリシー、キャンセル、および転送済みバイト数。 */
export interface FileTransferOptions {
  overwrite?: boolean
  signal?: AbortSignal
  onProgress?: (bytes: number) => void
}

/** A fingerprint of one captured File, including content and its reported metadata. */
export interface FileVersion {
  size: number
  lastModified: number
  digest: string
}

/** Optional precondition and notification correlation for writeFile and writeTextFile. */
export interface FileWriteOptions extends FileTransferOptions {
  /** null requires an absent target. undefined uses the regular overwrite policy. */
  expectedVersion?: FileVersion | null
  writeId?: string
}

/** OPFS と外部マウントの両方で使用するハンドル。 */
export interface DirectoryHandle extends FileSystemDirectoryHandle {
  getDirectoryHandle(name: string, options?: FileSystemGetDirectoryOptions): Promise<DirectoryHandle>
  queryPermission?(options: { mode: 'readwrite' }): Promise<FileSystemPermissionState>
  requestPermission?(options: { mode: 'readwrite' }): Promise<FileSystemPermissionState>
}

/** 操作先と分類を保持する共通エラー。 */
export class DesktopFileSystemError extends Error {
  constructor(
    readonly code: FileSystemErrorCode,
    message: string,
    readonly path?: string,
    options?: ErrorOptions
  ) {
    super(message, options)
    this.name = 'DesktopFileSystemError'
  }
}

/** ブラウザエラーを UI 用の分類へ変換する。 */
export function mapFileSystemError(error: unknown, path?: string, fallback: FileSystemErrorCode = 'UNKNOWN'): DesktopFileSystemError {
  if (error instanceof DesktopFileSystemError) return error
  const codes: Record<string, FileSystemErrorCode> = {
    NotFoundError: 'NOT_FOUND',
    TypeMismatchError: 'TYPE_CONFLICT',
    NotAllowedError: 'PERMISSION_DENIED',
    SecurityError: 'PERMISSION_DENIED',
    QuotaExceededError: 'QUOTA_EXCEEDED',
    AbortError: 'CANCELLED'
  }
  return new DesktopFileSystemError(
    (error instanceof Error && codes[error.name]) || fallback,
    error instanceof Error ? error.message : 'File system operation failed',
    path,
    { cause: error }
  )
}

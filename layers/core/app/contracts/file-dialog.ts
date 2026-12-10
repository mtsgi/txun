import type { FileRef, FileVersion } from '../utils/filesystem-types'

/** ファイルダイアログで切り替えられる名前付き形式。 */
export type FileDialogFormat = { id: string, label: string } & (
  | { allFiles: true, extensions?: never, filenames?: never, mimeTypes?: never, defaultExtension?: never }
  | { allFiles?: false, extensions?: readonly string[], filenames?: readonly string[], mimeTypes?: readonly string[], defaultExtension?: string }
)

/** フォルダ選択の表示と初期位置。 */
export interface OpenDirectoryDialogOptions {
  title?: string
  initialDirectory?: FileRef
}

/** 単一・複数ファイル選択の表示と形式。 */
export interface OpenFileDialogOptions extends OpenDirectoryDialogOptions {
  formats?: readonly FileDialogFormat[]
}

/** 保存先選択の表示、形式、推奨ファイル名。 */
export interface SaveFileDialogOptions extends OpenFileDialogOptions {
  suggestedName?: string
  verifyTargetVersion?: boolean
}

/** 確定した保存先と、選択した形式および上書きの許可。 */
export interface FileSaveResult {
  file: FileRef
  format: FileDialogFormat | null
  overwrite: boolean
  expectedVersion?: FileVersion | null
}

/** ファイルダイアログの操作と対応するオプション。 */
export type FileDialogRequestOptions
  = | { kind: 'open-file' | 'open-files', options: OpenFileDialogOptions }
    | { kind: 'open-directory', options: OpenDirectoryDialogOptions }
    | { kind: 'save-file', options: SaveFileDialogOptions }

/** ファイルダイアログを閉じた結果。 */
export type FileDialogOutcome = FileRef | FileRef[] | FileSaveResult | null

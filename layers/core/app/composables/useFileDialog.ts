import { useFileDialogStore } from '../stores/file-dialog'
import type { FileRef } from '../utils/filesystem-types'
import type { FileDialogOutcome, FileSaveResult, OpenDirectoryDialogOptions, OpenFileDialogOptions, SaveFileDialogOptions } from '../contracts/file-dialog'

export type { FileDialogFormat, FileSaveResult, OpenDirectoryDialogOptions, OpenFileDialogOptions, SaveFileDialogOptions } from '../contracts/file-dialog'

/** 親ウィンドウ内のファイル選択・保存先指定 API。 */
export interface FileDialogApi {
  openFile: (options?: OpenFileDialogOptions) => Promise<FileRef | null>
  openFiles: (options?: OpenFileDialogOptions) => Promise<FileRef[] | null>
  openDirectory: (options?: OpenDirectoryDialogOptions) => Promise<FileRef | null>
  saveFile: (options?: SaveFileDialogOptions) => Promise<FileSaveResult | null>
}

function singleRef(result: FileDialogOutcome): FileRef | null {
  return result && 'mountId' in result ? result : null
}

/** 指定したウィンドウでファイルやフォルダを選択する。 */
export function useFileDialog(windowId: string): FileDialogApi {
  const store = useFileDialogStore()
  return {
    openFile: async (options = {}) => singleRef(await store.request(windowId, { kind: 'open-file', options })),
    openFiles: async (options = {}) => {
      const result = await store.request(windowId, { kind: 'open-files', options })
      return Array.isArray(result) ? result : null
    },
    openDirectory: async (options = {}) => singleRef(await store.request(windowId, { kind: 'open-directory', options })),
    saveFile: async (options = {}) => {
      const result = await store.request(windowId, { kind: 'save-file', options })
      return result && 'file' in result ? result : null
    }
  }
}

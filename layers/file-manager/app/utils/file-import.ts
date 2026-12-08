import { DesktopFileSystemError } from '#layers/txunos-core/app/stores/filesystem'
import { isValidFsEntryName } from '#layers/txunos-core/app/utils/filesystem-path'
import type { DirectoryHandle } from '#layers/txunos-core/app/utils/filesystem-types'

/** インポートするファイルまたは階層付きフォルダ。 */
export type ImportItem
  = | { kind: 'file', name: string, file: File }
    | { kind: 'directory', name: string, children: ImportItem[] }

function validateName(name: string): void {
  if (!isValidFsEntryName(name)) throw new DesktopFileSystemError('INVALID_PATH', 'Invalid import path', name)
}

/** ファイル選択と webkitdirectory の相対パスを階層に変換する。 */
export function importFileList(files: Iterable<File>): ImportItem[] {
  const roots: ImportItem[] = []
  for (const file of files) {
    const parts = (file.webkitRelativePath || file.name).split('/')
    const name = parts.pop()!
    validateName(name)
    let current = roots
    for (const part of parts) {
      validateName(part)
      let folder = current.find((item): item is Extract<ImportItem, { kind: 'directory' }> => item.kind === 'directory' && item.name === part)
      if (!folder) {
        folder = { kind: 'directory', name: part, children: [] }
        current.push(folder)
      }
      current = folder.children
    }
    current.push({ kind: 'file', name, file })
  }
  return roots
}

/** ブラウザのディレクトリ選択ハンドルから空フォルダも含めて取得する。 */
export async function importHandle(handle: FileSystemHandle): Promise<ImportItem> {
  validateName(handle.name)
  if (handle.kind === 'file') {
    return { kind: 'file', name: handle.name, file: await (handle as FileSystemFileHandle).getFile() }
  }
  const children: ImportItem[] = []
  for await (const [, child] of (handle as DirectoryHandle).entries()) {
    children.push(await importHandle(child))
  }
  return { kind: 'directory', name: handle.name, children }
}

async function importEntry(entry: FileSystemEntry): Promise<ImportItem> {
  validateName(entry.name)
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => {
      (entry as FileSystemFileEntry).file(resolve, reject)
    })
    return { kind: 'file', name: entry.name, file }
  }

  const reader = (entry as FileSystemDirectoryEntry).createReader()
  const children: ImportItem[] = []
  while (true) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
    if (!batch.length) return { kind: 'directory', name: entry.name, children }
    for (const child of batch) children.push(await importEntry(child))
  }
}

/** ドロップイベント内で所有権を取得し、利用可能なブラウザ API から階層を読む。 */
export async function importDrop(data: DataTransfer): Promise<ImportItem[]> {
  const files = Array.from(data.files)
  const items = [...data.items].filter(item => item.kind === 'file')
  const resolved = await Promise.all(items.map(async (item) => {
    const entry = item.webkitGetAsEntry?.()
    const getHandle = (item as DataTransferItem & {
      getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>
    }).getAsFileSystemHandle
    const file = item.getAsFile()
    if (entry) return await importEntry(entry)
    const handle = await getHandle?.call(item).catch(() => null)
    if (handle) return await importHandle(handle)
    if (file) return importFileList([file])[0]
    return undefined
  }))
  if (resolved.some(item => item !== undefined)) return resolved.filter(item => item !== undefined)
  return importFileList(files)
}

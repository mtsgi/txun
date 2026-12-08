import { DesktopFileSystemError } from '#layers/txunos-core/app/stores/filesystem'
import type { FileRef, FileSystemEntry } from '#layers/txunos-core/app/stores/filesystem'
import { ZIP_EXPORT_DIRECTORY, zipExportLock } from '#layers/txunos-core/app/utils/filesystem-export-cache'
import { openOpfsNamespace } from '#layers/txunos-core/app/utils/filesystem-storage'

/** ZIP エクスポートに必要な読み取り API。 */
export interface ExportFileSystem {
  listDirectory: (target: FileRef) => Promise<FileSystemEntry[]>
  readFileBlob: (target: FileRef) => Promise<File>
}

/** ダウンロードを開始し、ブラウザが URL を取得する猶予を置いて解放する。 */
export function downloadFile(blob: Blob, name: string): Promise<void> {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  try {
    anchor.href = url
    anchor.download = name
    document.body.append(anchor)
    anchor.click()
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  } finally {
    anchor.remove()
  }

  // アンカーから開始したダウンロードの完了はページに通知されない。
  return new Promise((resolve) => {
    window.setTimeout(() => {
      URL.revokeObjectURL(url)
      resolve()
    }, 60_000)
  })
}

interface ZipExportOptions {
  signal: AbortSignal
  onProgress: (bytes: number) => void
}

/** 選択項目を ZIP64 対応のストリームとして書き出す。 */
export async function writeZipArchive(
  fs: ExportFileSystem,
  entries: FileSystemEntry[],
  output: WritableStream,
  { signal, onProgress }: ZipExportOptions
): Promise<void> {
  const { ZipWriter, BlobReader } = await import('@zip.js/zip.js')
  const writer = new ZipWriter(output, { useWebWorkers: false })
  let bytes = 0

  async function add(entry: FileSystemEntry, path: string): Promise<void> {
    signal.throwIfAborted()
    if (entry.kind === 'directory') {
      await writer.add(path + '/', undefined, { directory: true, signal })
      for (const child of await fs.listDirectory(entry)) {
        await add(child, `${path}/${child.name}`)
      }
      return
    }

    const file = await fs.readFileBlob(entry)
    await writer.add(path, new BlobReader(file), {
      signal,
      // 圧縮可否に関わらず、ファイル全体をメモリに展開しない。
      level: 0,
      onprogress: count => onProgress(bytes + count)
    })
    bytes += file.size
  }

  const used = new Set<string>()
  for (const entry of entries) {
    let name = entry.name
    for (let index = 2; used.has(name); index++) name = `${entry.name} (${index})`
    used.add(name)
    await add(entry, name)
  }
  signal.throwIfAborted()
  await writer.close()
}

/** OPFS の一時ファイルに ZIP を作成してブラウザのダウンロードへ渡す。 */
export async function exportZip(fs: ExportFileSystem, entries: FileSystemEntry[], options: ZipExportOptions): Promise<void> {
  if (typeof navigator.storage?.getDirectory !== 'function') {
    throw new DesktopFileSystemError('UNSUPPORTED', 'Archive downloads require OPFS')
  }
  options.signal.throwIfAborted()
  const cache = await (await openOpfsNamespace()).getDirectoryHandle(ZIP_EXPORT_DIRECTORY, { create: true })
  const name = `export-${crypto.randomUUID()}.zip`
  const downloadName = entries.length === 1 ? `${entries[0]!.name}.zip` : 'TxunOS.zip'

  // ダウンロード開始で呼び出し元に返し、後始末が済むまで一時ファイルのロックを維持する。
  return await new Promise<void>((resolve, reject) => {
    async function stage(): Promise<void> {
      options.signal.throwIfAborted()
      try {
        const file = await cache.getFileHandle(name, { create: true })
        const output = await file.createWritable()
        try {
          await writeZipArchive(fs, entries, output, options)
        } catch (error) {
          await output.abort().catch(() => {})
          throw error
        }
        const archive = await file.getFile()
        options.signal.throwIfAborted()
        const released = downloadFile(archive, downloadName)
        resolve()
        await released
      } finally {
        await cache.removeEntry(name).catch(() => {})
      }
    }

    const locks = navigator.locks
    const task = locks ? locks.request(zipExportLock(name), stage) : stage()
    void task.catch(reject)
  })
}

import { DesktopFileSystemError } from '#layers/txunos-core/app/stores/filesystem'
import type { FileRef, FileSystemEntry } from '#layers/txunos-core/app/stores/filesystem'
import { openOpfsNamespace } from '#layers/txunos-core/app/utils/filesystem-storage'

/** ZIP エクスポートに必要な読み取り API。 */
export interface ExportFileSystem {
  listDirectory: (target: FileRef) => Promise<FileSystemEntry[]>
  readFileBlob: (target: FileRef) => Promise<File>
}

/** ブラウザにダウンロードを渡す。 */
export function downloadFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  // ダウンロードが開始されるまでオブジェクト URL を保持する。
  window.setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 60_000)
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
  const cache = await (await openOpfsNamespace()).getDirectoryHandle('exports', { create: true })
  const now = Date.now()
  for await (const [name] of cache.entries()) {
    const created = Number(name.split('-')[0])
    if (created && now - created > 24 * 60 * 60 * 1000) await cache.removeEntry(name).catch(() => {})
  }
  const name = `${now}-${crypto.randomUUID()}.zip`
  try {
    const file = await cache.getFileHandle(name, { create: true })
    const output = await file.createWritable()
    try {
      await writeZipArchive(fs, entries, output, options)
    } catch (error) {
      await output.abort().catch(() => {})
      throw error
    }
    options.signal.throwIfAborted()
    downloadFile(await file.getFile(), entries.length === 1 ? `${entries[0]!.name}.zip` : 'TxunOS.zip')
  } catch (error) {
    await cache.removeEntry(name).catch(() => {})
    throw error
  }
}

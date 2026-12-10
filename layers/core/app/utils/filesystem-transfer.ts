import { DesktopFileSystemError, mapFileSystemError } from './filesystem-types'
import { getFileVersion, sameFileVersion } from './filesystem-version'
import type { DirectoryHandle, FileTransferOptions, FileWriteOptions } from './filesystem-types'

/** 不在とアクセスエラーを区別して子ハンドルを取得する。 */
export async function findEntry(parent: DirectoryHandle, name: string): Promise<FileSystemHandle | undefined> {
  try {
    return await parent.getFileHandle(name)
  } catch (error) {
    const code = mapFileSystemError(error).code
    if (code === 'NOT_FOUND') return undefined
    if (code !== 'TYPE_CONFLICT') throw error
  }
  try {
    return await parent.getDirectoryHandle(name)
  } catch (error) {
    if (mapFileSystemError(error).code === 'NOT_FOUND') return undefined
    throw error
  }
}

/** ファイル書き込みを確定する。失敗時は既存ファイルを保持し、新規プレースホルダーを除去する。 */
export async function writeEntry(
  parent: DirectoryHandle,
  name: string,
  input: string | Blob | ReadableStream<Uint8Array>,
  options: FileWriteOptions
): Promise<'create' | 'update'> {
  options.signal?.throwIfAborted()
  const existing = await findEntry(parent, name)
  if (options.expectedVersion !== undefined) {
    const expected = options.expectedVersion
    const unchanged = expected === null
      ? !existing
      : existing?.kind === 'file' && sameFileVersion(expected,
        await getFileVersion(await (existing as FileSystemFileHandle).getFile(), options.signal))
    if (!unchanged) throw new DesktopFileSystemError('FILE_CHANGED', 'Destination changed', name)
  }
  if (existing && !options.overwrite) {
    throw new DesktopFileSystemError('ALREADY_EXISTS', 'Destination already exists', name)
  }
  if (existing?.kind === 'directory') {
    throw new DesktopFileSystemError('TYPE_CONFLICT', 'Destination is a directory', name)
  }
  let file: FileSystemFileHandle | undefined
  let writable: FileSystemWritableFileStream | undefined
  try {
    file = existing as FileSystemFileHandle | undefined ?? await parent.getFileHandle(name, { create: true })
    writable = await file.createWritable()
    const stream = typeof input === 'string'
      ? new Blob([input]).stream()
      : input instanceof Blob ? input.stream() : input
    let bytes = 0
    await stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength
        controller.enqueue(chunk)
        options.onProgress?.(bytes)
      }
    })).pipeTo(writable, { signal: options.signal })
    return existing ? 'update' : 'create'
  } catch (error) {
    await writable?.abort().catch(() => {})
    if (!existing && file) {
      const current = await findEntry(parent, name).catch(() => undefined)
      if (await current?.isSameEntry(file).catch(() => false)) {
        await parent.removeEntry(name).catch(() => {})
      }
    }
    throw mapFileSystemError(error, name, 'WRITE_FAILED')
  }
}

/** ハンドルの実体が重なる転送と上書き時の種別衝突を検出する。 */
export async function validateTransfer(
  source: FileSystemHandle,
  parent: DirectoryHandle,
  destination: FileSystemHandle | undefined,
  destinationPath: string,
  options: FileTransferOptions
): Promise<void> {
  options.signal?.throwIfAborted()
  const sourceDirectory = source.kind === 'directory' ? source as DirectoryHandle : undefined
  const destinationDirectory = destination?.kind === 'directory' ? destination as DirectoryHandle : undefined
  if (
    (destination && await source.isSameEntry(destination))
    || (sourceDirectory && await sourceDirectory.resolve(parent) !== null)
    || (destinationDirectory && await destinationDirectory.resolve(source) !== null)
  ) {
    throw new DesktopFileSystemError('INVALID_PATH', 'Source and destination overlap', destinationPath)
  }

  if (destination && !options.overwrite) {
    throw new DesktopFileSystemError('ALREADY_EXISTS', 'Destination already exists', destinationPath)
  }
  if (destination && source.kind !== destination.kind) {
    throw new DesktopFileSystemError('TYPE_CONFLICT', 'Source and destination types differ', destinationPath)
  }
  if (sourceDirectory && destinationDirectory) {
    for await (const [name, entry] of sourceDirectory.entries()) {
      const child = await findEntry(destinationDirectory, name)
      if (child) await validateTransfer(entry, destinationDirectory, child, `${destinationPath}/${name}`, options)
    }
  }
}

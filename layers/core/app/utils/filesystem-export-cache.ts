import type { DirectoryHandle } from './filesystem-types'

/** 一時 ZIP だけが保存される OPFS 名前空間内のディレクトリ。 */
export const ZIP_EXPORT_DIRECTORY = 'exports'

const UUID = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}'
const LOCKED_ARCHIVE = new RegExp(`^export-${UUID}\\.zip$`)
const LEGACY_ARCHIVE = new RegExp(`^(\\d{13})-${UUID}\\.zip$`)
const LEGACY_GRACE_MS = 24 * 60 * 60 * 1000

/** 同じアーカイブの生成・ダウンロード待機・回収を調停するロック名。 */
export function zipExportLock(name: string): string {
  return `txunos-filesystem:export:${name}`
}

/** 未完了のエクスポートやダウンロード待機中のファイルを除いて一時領域を回収する。 */
export async function recoverZipExports(namespace: DirectoryHandle): Promise<void> {
  const locks = navigator.locks
  // ロックを共有できないブラウザでは別タブの処理中ファイルを判別できない。
  if (!locks) return

  const cache = await namespace.getDirectoryHandle(ZIP_EXPORT_DIRECTORY).catch((error: unknown) => {
    if (error instanceof DOMException && error.name === 'NotFoundError') return undefined
    throw error
  })
  if (!cache) return
  for await (const [name, entry] of cache.entries()) {
    if (entry.kind !== 'file') continue
    if (LOCKED_ARCHIVE.test(name)) {
      await locks.request(zipExportLock(name), { ifAvailable: true }, async (lock) => {
        if (lock) await cache.removeEntry(name).catch(() => {})
      })
    } else {
      // 旧版の一時ファイルにはロックがないため、従来の保持期間を経過したものに限る。
      const createdAt = Number(LEGACY_ARCHIVE.exec(name)?.[1])
      if (Date.now() - createdAt > LEGACY_GRACE_MS) await cache.removeEntry(name).catch(() => {})
    }
  }
}

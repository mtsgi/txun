import type { TxunRuntimeApi } from '../../layers/browser/app/types/runtime'

declare global {
  interface Window {
    txun?: TxunRuntimeApi
  }
}

// #region browser-runtime-storage
/** ローカルサイトの永続データブリッジ（window.txun.storage）の安全な利用例。 */
export async function loadAndSaveSiteState(note: string): Promise<{ siteId: string, notes: string[], bytes: number }> {
  const runtime = window.txun
  if (!runtime) throw new Error('window.txun is only available inside TxunOS local site sandboxes.')

  const raw = await runtime.storage.getItem('notes')
  const parsed: string[] = raw ? JSON.parse(raw) as string[] : []
  const next = [...parsed, note]
  await runtime.storage.setItem('notes', JSON.stringify(next))
  const bytes = await runtime.storage.usage()
  return { siteId: runtime.location.siteId, notes: next, bytes }
}
// #endregion browser-runtime-storage

// #region browser-runtime-files
/** Core 共通ファイルダイアログ経由での明示的な読み込み・保存（window.txun.files）。 */
export async function importAndExportMarkdown(): Promise<string | null> {
  const runtime = window.txun
  if (!runtime) return null

  const picked = await runtime.files.pickFiles({
    title: 'Import Markdown',
    extensions: ['md', 'txt'],
    multiple: false
  })
  const first = picked[0]
  if (!first) return null

  const content = first.text()
  const saved = await runtime.files.saveFile({
    title: 'Export Copy',
    suggestedName: `copy-${first.name}`,
    content,
    mimeType: 'text/markdown',
    extensions: ['md']
  })
  return saved.saved ? (saved.name ?? first.name) : null
}
// #endregion browser-runtime-files

// #region browser-runtime-memo-app
/** オフライン ToDo / メモアプリ用スクリプト例（app.js）。 */
export interface MemoItem {
  id: string
  text: string
  done: boolean
}

export async function createMemoController(storageKey = 'memo-items') {
  const runtime = window.txun
  if (!runtime) throw new Error('TxunOS local runtime is required')
  const api = runtime

  async function readAll(): Promise<MemoItem[]> {
    const raw = await api.storage.getItem(storageKey)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as unknown
      return Array.isArray(parsed) ? parsed as MemoItem[] : []
    } catch {
      return []
    }
  }

  async function writeAll(items: MemoItem[]): Promise<void> {
    await api.storage.setItem(storageKey, JSON.stringify(items))
  }

  async function addItem(text: string): Promise<MemoItem[]> {
    const items = await readAll()
    const next = [...items, { id: crypto.randomUUID(), text: text.trim(), done: false }]
    await writeAll(next)
    return next
  }

  async function exportBackup(): Promise<boolean> {
    const items = await readAll()
    const res = await api.files.saveFile({
      suggestedName: 'memos-backup.json',
      content: JSON.stringify(items, null, 2),
      mimeType: 'application/json',
      extensions: ['json']
    })
    return res.saved
  }

  return { readAll, addItem, exportBackup }
}
// #endregion browser-runtime-memo-app

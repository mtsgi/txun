import { DEFAULT_MOUNT_ID } from '../stores/filesystem'
import type { FileRef } from '../stores/filesystem'

const STORAGE_KEY = 'file-manager-favorites-v2'

/** 同じドライブに属する同じパスかを判定する。 */
export function sameFileRef(a: FileRef, b: FileRef): boolean {
  return a.mountId === b.mountId && a.path === b.path
}

/** Files とファイルダイアログで参照するお気に入り。 */
export function useFileFavorites() {
  const favorites = useState<FileRef[]>('file-favorites', () => [])
  const legacy = useState<string[]>('legacy-file-favorites', () => [])
  const loaded = useState('file-favorites-loaded', () => false)

  function load(): void {
    if (loaded.value) return
    loaded.value = true
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) {
        const { entries, unassigned } = JSON.parse(saved)
        favorites.value = entries
        legacy.value = unassigned
        return
      }
      const old = localStorage.getItem('file-manager-favorites')
      legacy.value = old ? (JSON.parse(old) as unknown[]).filter((value): value is string => typeof value === 'string') : []
      favorites.value = old ? [] : [{ mountId: DEFAULT_MOUNT_ID, path: '/' }]
    } catch {
      // 読み取れない設定は保存済みのまま保持する。
    }
  }

  function save(): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ entries: favorites.value, unassigned: legacy.value }))
  }

  function toggle(target: FileRef): void {
    if (favorites.value.some(item => sameFileRef(item, target))) {
      favorites.value = favorites.value.filter(item => !sameFileRef(item, target))
    } else {
      favorites.value.push({ mountId: target.mountId, path: target.path })
    }
    save()
  }

  function assign(target: FileRef): void {
    if (!favorites.value.some(item => sameFileRef(item, target))) favorites.value.push(target)
    legacy.value = legacy.value.filter(path => path !== target.path)
    save()
  }

  return { favorites, legacy, load, toggle, assign }
}

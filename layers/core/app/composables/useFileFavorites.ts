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
  const loaded = useState('file-favorites-loaded', () => false)

  async function load() {
    if (loaded.value) return
    loaded.value = true
    const saved = await useAppStorage('file-manager')
      .loadState<FileRef[]>(STORAGE_KEY)
      .catch(() => null)
    if (loaded.value && !favorites.value.length) favorites.value = saved ?? [{ mountId: DEFAULT_MOUNT_ID, path: '/' }]
  }

  function save() {
    void useAppStorage('file-manager').saveState(STORAGE_KEY, favorites.value).catch(console.error)
  }

  function toggle(target: FileRef): void {
    if (favorites.value.some(item => sameFileRef(item, target))) {
      favorites.value = favorites.value.filter(item => !sameFileRef(item, target))
    } else {
      favorites.value.push({ mountId: target.mountId, path: target.path })
    }
    save()
  }

  return { favorites, load, toggle }
}

/** Files と共通ダイアログでサムネイル設定を共有する。 */
export function useFilePreviews() {
  const enabled = useState('file-previews', () => true)
  const ready = useState('file-previews-ready', () => false)
  if (!ready.value) {
    ready.value = true
    void useAppStorage('file-manager')
      .loadState<boolean>('previews')
      .then((value) => {
        enabled.value = value ?? true
      })
      .catch(() => {})
    onStorageClear((id, area) => {
      if (id === 'file-manager' && area === 'data') enabled.value = true
    })
  }
  return computed({
    get: () => enabled.value,
    set: (value: boolean) => {
      enabled.value = value
      void useAppStorage('file-manager').saveState('previews', value).catch(console.error)
    }
  })
}

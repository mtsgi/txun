import { registerDesktop, retireLegacy } from '../utils/app-reset'

export default defineNuxtPlugin(async (app) => {
  useThumbnail()
  const desktop = useDesktopStore()
  const dialog = useWindowDialog()
  const camera = useCameraStore()
  const clipboard = useClipboardStore()
  const calendar = useCalendarEvents()
  const favorites = useFileFavorites()
  const loaded = useState('file-favorites-loaded', () => false)
  const base = new URL(useRuntimeConfig().app.baseURL, location.origin).pathname.replace(/\/?$/, '/')
  onStorageClear((id, area) => {
    if (area !== 'data') return
    if (id === 'clipboard') clipboard.$reset()
    if (id === 'calendar') {
      calendar.events.value = []
      calendar.isLoaded.value = false
    }
    if (id === 'file-manager') {
      favorites.favorites.value = []
      loaded.value = false
    }
    if (id === 'camera') camera.clearPhotos()
  })
  await registerDesktop(desktop).catch(console.error)
  app.hook('app:mounted', () => {
    if (!globalThis.indexedDB) return
    void retireLegacy(base, () => dialog.alert({
      title: 'TxunOS • Storage upgrade',
      description: desktop.locale === 'ja'
        ? '旧版のアプリ設定、履歴、ブックマーク、お気に入り、未保存原稿、保存済みDocs、アプリ固有データとキャッシュを初期化します。保存済みファイル、ドライブ、OS・既定アプリ・デスクトップ設定は保持されます。'
        : 'This upgrade resets old app preferences, history, bookmarks, favorites, drafts, saved Docs and other app data and caches. Files, mounts, OS, defaults and virtual desktops are preserved.'
    })).catch(console.error)
  })
})

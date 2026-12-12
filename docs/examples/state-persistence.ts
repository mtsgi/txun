// #region state-persistence
/** アプリ固有の設定スキーマ。 */
export interface MyAppPreferences {
  wordWrap: boolean
  fontSize: number
  lastOpenedPath: string | null
}

const STORAGE_KEY = 'my-app-preferences-v1'
const DEFAULT_PREFS: MyAppPreferences = {
  wordWrap: true,
  fontSize: 14,
  lastOpenedPath: null
}

/** IndexedDB からアプリ設定を読み込み、更新時に保存するコンポーザブル例。 */
export function useMyAppPreferences() {
  const { loadState, saveState, deleteState } = useAppStorage('my-app')
  const prefs = ref<MyAppPreferences>({ ...DEFAULT_PREFS })

  async function restore(): Promise<void> {
    const saved = await loadState<Partial<MyAppPreferences>>(STORAGE_KEY)
    if (saved) {
      prefs.value = { ...DEFAULT_PREFS, ...saved }
    }
  }

  async function persist(patch: Partial<MyAppPreferences>): Promise<void> {
    prefs.value = { ...prefs.value, ...patch }
    await saveState(STORAGE_KEY, prefs.value)
  }

  async function reset(): Promise<void> {
    prefs.value = { ...DEFAULT_PREFS }
    await deleteState(STORAGE_KEY)
  }

  return { prefs, restore, persist, reset }
}
// #endregion state-persistence

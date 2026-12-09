---
id: cookbook/state-persistence
title: 設定・状態の永続化
description: useDesktopStorage を使って IndexedDB にアプリ設定を安全に保存・復元・リセットするコンポーザブル実装レシピです。
section: cookbook
order: 4
keywords:
  - cookbook
  - persistence
  - useDesktopStorage
  - IndexedDB
  - 永続化
---

<a id="storage-composable"></a>
## 設定永続化コンポーザブルの実装

アプリごとに一意かつバージョン付きのキー（例: `'my-app-preferences-v1'`）を用意し、既定値とマージしながら復元することで、将来のフィールド追加にも安全に対応できます。

```ts title="useMyAppPreferences.ts" sample="state-persistence"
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
  const { loadState, saveState, deleteState } = useDesktopStorage()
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
```

<a id="best-practices"></a>
## 運用のポイント

- 既存の設定キー（`user-settings`, `clipboard-history`, `intent-preferences` 等）と衝突しない専用プレフィックスを付けてください。
- バイナリファイルや大きなドキュメントデータは `useDesktopStorage` ではなく [ファイルシステム API](../api/filesystem.md#fileref-model)（OPFS）を利用します。

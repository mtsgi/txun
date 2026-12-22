---
id: api/devices-storage
title: デバイス・状態保存
description: IndexedDB 状態永続化 useAppStorage、ハードウェアデバイスストア（Bluetooth/HID/Serial/Gamepad/Camera）、PWA 連携の API リファレンス。
section: api
order: 7
apiGroup: devices-storage
keywords:
  - useAppStorage
  - IndexedDB
  - useDeviceStore
  - useCameraStore
  - usePwaInstall
---

<a id="desktop-storage"></a>
## IndexedDB 永続化（`useAppStorage`）

アプリ設定や軽量な状態の永続化には `useAppStorage('my-app')` の `saveState(key, value)`・`loadState<T>(key)`・`deleteState(key)` を使用します。Vue のリアクティブ Proxy は内部でプレーン JSON に正規化してから保存されるため安全です。実例は [設定・状態の永続化クックブック](../cookbook/state-persistence.md#storage-composable) を参照してください。

設定からのデータ削除は、まず対象アプリの新規起動を全タブで止めます。終了準備中は、既存ウィンドウの終了処理を実行しているタブで、そのアプリの保存を続けられます。終了ガードは復元セッションなどの確定書き込みを必ず await してください。キャンセル・保存失敗・終了拒否では削除を中止します。すでに保存した実ファイルは保持されます。

全タブの終了確認後はアプリからの書き込みを禁止し、名前空間ロックと IndexedDB トランザクションで消去と世代更新を制御します。消去前に取得したハンドルでの遅延保存は AbortError になります。処理前に取得したハンドルを使い続け、古い値を新しいハンドルで再送しないでください。onStorageClear で実行時状態を初期化します。実行元が終了した場合、他のタブはロック解放後に確定済み世代を照合してから起動を再開します。clear() 自体は指定領域の消去だけを行い、終了ガードを呼びません。

Browser と独立 Web アプリのように複数アプリで共有するスコープを削除する場合は、`resetStorageScope(desktop, scopeId, relatedAppIds)` および `registerStorageStopHook(hook)` を使用して関連ウィンドウと実行セッションを全タブで安全に停止してから消去します。詳細は [Web アプリの登録と実行](../guide/web-apps.md#permissions-and-shared-storage) を参照してください。

<a id="hardware-devices"></a>
## デバイス・カメラ・PWA API

- `useDeviceStore()` は Web Bluetooth、WebHID、Web Serial、Gamepad API の接続状態を統合管理します。
- `useCameraStore()` は MediaDevices / ImageCapture API を通じたカメラ一覧とストリーム制御を提供します。
- `usePwaInstall()` は PWA インストールプロンプトとスタンドアロン状態の判定を提供します。

<a id="shared-previews"></a>
## useThumbnail

外部 Layer でも使える例です。生成とキャンセルは [Gallery ガイド](../guide/gallery.md#contract) を参照してください。

Gallery・Files・共通ダイアログは同一シェル内で画像最大3件、動画1件を共有します。画像の推定費用はファイルサイズと1画素6バイトの合計で、同時に160 MiBまでです。Worker では32 MiB・2,600万画素・一辺16,384pxを上限とし、メインスレッドでは4 MiB・200万画素までの1件に制限します。縮小指定はブラウザの実メモリを保証しません。キャンセル後も進行中のデコードが完了または Worker が終了するまで枠を保持します。要求のタイムアウト、上限超過、破損時は undefined を返すため、アイコンを表示してください。

```ts sample="shared-preview"
import type { FileSystemEntry } from '#layers/txunos-core/app/utils/filesystem-types'

export function usePreviewExample() {
  const service = useThumbnail()
  let controller = new AbortController()
  const unsubscribe = onStorageClear((id) => {
    if (id !== 'example') return
    controller.abort()
    controller = new AbortController()
  })
  onScopeDispose(() => {
    unsubscribe()
    controller.abort()
  })

  async function inspect(entry: FileSystemEntry) {
    const state = useAppStorage('example', 'cache')
    const { signal } = controller
    const preview = await service.request(entry, signal, 2)
    if (!preview || signal.aborted) return
    const { width, height } = preview
    try {
      await state.saveState('dimensions', { width, height })
      if (!signal.aborted) return preview.blob
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) throw error
    }
  }

  return { inspect }
}
```

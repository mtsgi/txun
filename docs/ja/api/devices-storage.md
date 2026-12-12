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

処理を開始する前にハンドルを取得し、完了まで保持してください。設定からの削除中は対象アプリの保存やユーザーデータの読み出しが AbortError になる場合があります。削除中に取得したハンドルと消去前の世代で開始した書き込みは破棄します。onStorageClear で実行時状態を初期化し、新しい操作でのみハンドルを取り直してください。古い値の自動再保存は避けてください。clear() は指定した領域だけを消去する低水準操作です。アプリの終了確認は設定からのデータ削除時に行います。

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

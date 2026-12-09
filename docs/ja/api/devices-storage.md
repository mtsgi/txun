---
id: api/devices-storage
title: デバイス・状態保存
description: IndexedDB 状態永続化 useDesktopStorage、ハードウェアデバイスストア（Bluetooth/HID/Serial/Gamepad/Camera）、PWA 連携の API リファレンス。
section: api
order: 7
apiGroup: devices-storage
keywords:
  - useDesktopStorage
  - IndexedDB
  - useDeviceStore
  - useCameraStore
  - usePwaInstall
---

<a id="desktop-storage"></a>
## IndexedDB 永続化（`useDesktopStorage`）

アプリ設定や軽量な状態の永続化には `useDesktopStorage()` の `saveState(key, value)`・`loadState<T>(key)`・`deleteState(key)` を使用します。Vue のリアクティブ Proxy は内部でプレーン JSON に正規化してから保存されるため安全です。実例は [設定・状態の永続化クックブック](../cookbook/state-persistence.md#storage-composable) を参照してください。

<a id="hardware-devices"></a>
## デバイス・カメラ・PWA API

- `useDeviceStore()` は Web Bluetooth、WebHID、Web Serial、Gamepad API の接続状態を統合管理します。
- `useCameraStore()` は MediaDevices / ImageCapture API を通じたカメラ一覧とストリーム制御を提供します。
- `usePwaInstall()` は PWA インストールプロンプトとスタンドアロン状態の判定を提供します。

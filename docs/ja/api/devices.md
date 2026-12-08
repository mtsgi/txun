---
title: "デバイス API"
description: "ブラウザ対応を確認してデバイス・カメラストアを利用します。"
order: 160
---

# デバイス API

<a name="devices"></a>

## デバイス接続

`useDeviceStore` で Bluetooth、HID、シリアル、ゲームパッドの状態を管理します。ペアリングと接続はユーザー操作で開始します。対応状況はブラウザ、HTTPS または localhost、ユーザー権限に依存します。接続したデバイスはストアの切断アクションで解除し、ゲームパッドの監視は必要な期間だけ有効にします。

<a name="camera"></a>

## カメラのライフサイクル

`useCameraStore` でメディアストリームを開始し、video 要素に紐づけ、利用終了時に停止します。`capturePhoto` が `null` を返す場合を処理してください。破棄時にストリームを解放し、ブラウザがデバイスの利用を終了できるようにします。

<a name="reference"></a>

## 型リファレンス

現在の実装から生成した Core の宣言と公開メンバーです。

<!-- docs-api: devices -->

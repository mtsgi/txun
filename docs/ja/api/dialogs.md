---
id: api/dialogs
title: ダイアログ
description: ウィンドウ単位の確認・入力・警告ダイアログ useWindowDialog と共通ファイル選択・保存ダイアログ useFileDialog の API リファレンス。
section: api
order: 5
apiGroup: dialogs
keywords:
  - useWindowDialog
  - useFileDialog
  - confirm
  - prompt
  - alert
  - destructive
---

<a id="window-dialog"></a>
## ウィンドウ共通ダイアログ（`useWindowDialog`）

アプリ内からは `useWindowDialog(props.windowId)` を呼び出し、`prompt` / `confirm` / `alert` を `await` します。所有ウィンドウが閉じられると未確定のダイアログ要求は自動的にキャンセル（`null` / `false`）されます。

> [!WARNING]
> 削除・リセットなどの破壊的操作では必ず `destructive: true` を指定し、確認前に操作対象を確定したうえで、確定後も対象が存在する場合のみ実行してください。

<a id="file-dialog"></a>
## 共通ファイルダイアログ（`useFileDialog`）

`useFileDialog().open({ mode, filters, multiple, initialPath, mountId })` により、OPFS 内蔵ドライブと外部マウントをまたぐファイル選択・フォルダ選択・保存先指定モーダルを呼び出せます。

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

アプリが所有する通常要求は、ファイルダイアログも含めてウィンドウごとに到着順で表示されます。上書き確認やフォルダ名入力はファイルダイアログに重なり、最前面だけがキーボード入力を受け取ります。`windowId` を省略した `useWindowDialog()` の要求はデスクトップ全体に表示されます。

<a id="file-dialog"></a>
## 共通ファイルダイアログ

`useFileDialog(windowId)` は親ウィンドウの大きさに応じたファイルダイアログを表示します。ファイルやフォルダは `{ mountId, path }` で識別され、どの操作もキャンセル時は `null` を返します。

高さの小さいウィンドウでは、ダイアログ内をスクロールしてファイル一覧・入力欄・操作ボタンにアクセスできます。ウィンドウ操作はタイトルバーから行えます。

| 操作 | 確定時の結果 |
| --- | --- |
| `openFile(options?)` | ファイル 1 件の `FileRef` |
| `openFiles(options?)` | 選択順の `FileRef[]`。フォルダやドライブを移動しても選択を保持 |
| `openDirectory(options?)` | 選択したフォルダの `FileRef`。未選択なら現在地 |
| `saveFile(options?)` | 保存先 `file`、選択形式 `format`、上書き許可 `overwrite` を持つ `FileSaveResult` |

初期フォルダは `initialDirectory`、アプリごとに記録した前回の確定先、標準ドライブのルートの順で決まります。ファイル選択と保存は `formats` で名前付きの形式を切り替えられます。拡張子、MIME、`image/*` や `*/*` を指定できます。`allFiles: true` の形式では拡張子補完を行いません。

保存では `suggestedName` を初期入力に使います。拡張子の指定がなければ選択形式の `defaultExtension` を補完します。明示した拡張子が形式と異なる場合は警告されます。既存ファイルを選ぶと、補完後の宛先に対して上書き確認が表示されます。確定後、呼び出し元が `file` と `overwrite` をファイルシステムに渡して書き込み、衝突や権限エラーを処理します。

選択・複数選択・保存のコードは [ファイル操作のレシピ](../cookbook/file-operations.md#open-and-read) を参照してください。

<a id="multiple-choices"></a>
## 複数の操作

useWindowDialog(windowId).choose() から、ID とラベルを指定した操作を選べます。危険色も指定できます。選択した ID またはキャンセルを示す null が返ります。

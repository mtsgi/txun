---
title: "共通ダイアログ"
description: "シェルの共通ダイアログで入力、確認、ファイル選択を行います。"
order: 140
---

# 共通ダイアログ

<a name="window"></a>

## ウィンドウダイアログ

`useWindowDialog(windowId)` で `alert`、`confirm`、`prompt` を使います。`confirm` は真偽値を返し、入力中止の場合は `prompt` が `null` を返します。削除などでは `destructive: true` を指定し、確認前の操作対象を保持して確定後に再検証します。シェルの `DesktopWindowDialog` が表示を担当します。

<a name="files"></a>

## ファイルダイアログ

`useFileDialog().open` はファイル選択、ディレクトリ選択、保存先選択を提供します。単一の `FileDialogResult`、複数選択時の配列、中止時の `null` を判定します。結果にはマウントを含む参照があり、承認済みの上書き情報が付く場合があります。表示はシェルの `DesktopFileDialog` が担当します。[利用例](../cookbook/dialogs.md)を参照してください。

<a name="reference"></a>

## 型リファレンス

現在の実装から生成した Core の宣言と公開メンバーです。

<!-- docs-api: dialogs -->

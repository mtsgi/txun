---
title: "ファイルシステム・OPFS・FileRef"
description: "マウントを明示するファイル参照でデスクトップのファイルシステムを操作します。"
order: 120
---

# ファイルシステム・OPFS・FileRef

<a name="mounts"></a>

## マウントと参照

`FileRef` は `mountId` と `path` を持ちます。パスはマウント内の絶対パスで、`/` はそのルートです。`defaultMountId` は既定の OPFS ドライブを指します。ほかに名前付き内蔵ドライブや、ブラウザが対応する場合の外部ディレクトリを利用できます。ナビゲーション、お気に入り、ダイアログ、Intent ではパスとマウント ID を一緒に保持します。

<a name="operations"></a>

## 読み書きと転送

起動時にドライブを解決する前に `restoreMounts` を待ちます。`listDirectory` と `stat` で項目を調べ、用途に応じて `readTextFile` または `readFileBlob` で内容を読みます。書き込み・コピー・移動では明示的に保存先を渡します。上書きの意図を確認した場合に `overwrite: true` を渡します。変更購読で一覧を更新し、コンポーネントの破棄時に解除します。[読み書きの例](../cookbook/files.md)を参照してください。

<a name="permissions"></a>

## 権限とエラー

外部ディレクトリのハンドル取得や権限要求はユーザー操作を起点にします。`DesktopFileSystemError.code` を確認し、復元可能な権限エラーには再試行を提供します。OPFS はオリジン単位です。API で容量を推定し永続化を要求できますが、クォータと永続化の可否はブラウザによって変わります。

<a name="reference"></a>

## 型リファレンス

現在の実装から生成した Core の宣言と公開メンバーです。

<!-- docs-api: filesystem -->

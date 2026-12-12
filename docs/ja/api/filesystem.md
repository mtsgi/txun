---
id: api/filesystem
title: ファイルシステム・OPFS・FileRef
description: OPFS 内蔵ドライブと外部マウントを透過的に扱う useFileSystem・FileRef・エラー型・パスユーティリティの API リファレンス。
section: api
order: 3
apiGroup: filesystem
keywords:
  - useFileSystem
  - useFileSystemStore
  - FileRef
  - OPFS
  - normalizeFsPath
  - DesktopFileSystemError
---

<a id="fileref-model"></a>
## 明示参照モデル（`FileRef`）

TxunOS のファイルシステム API は暗黙の「現在ドライブ」に依存せず、すべての操作に `{ mountId, path }` の `FileRef` を明示指定します。

- 内蔵 OPFS ドライブの既定マウント ID は定数 `DEFAULT_MOUNT_ID` です。
- 外部マウント（File System Access API）も同一の `useFileSystem()` インターフェースで読み書き・コピー・移動できます。

<a id="error-and-subscriptions"></a>
## エラー分類と変更購読

- 失敗時はすべて `DesktopFileSystemError`（`code: FileSystemErrorCode`）に正規化されます。UI 表示文言は `useFileSystemMessages()` で現在の表示言語へ変換できます。
- `useFileSystem().subscribe(listener)` で他ウィンドウによるファイル作成・更新・削除・移動をリアルタイムに購読し、ビューを再同期できます。実例は [ファイル操作クックブック](../cookbook/file-operations.md#open-and-read) を参照してください。

<a id="verified-write"></a>
## ファイル版を照合する書き込み

取得した同じバイト列とメタデータから本文とファイル版を求めます。expectedVersion は TxunOS のファイル操作キュー内で照合されます。不一致時は FILE_CHANGED が返り、成功通知は writeId で識別できます。Web Locks は排他に参加する TxunOS ブラウザタブ間を調整します。ネイティブアプリや排他に参加しないコードは照合から確定までの間にファイルを変更できます。書き込まれた版を確認する必要がある場合は再読み込みしてください。

~~~ts title="verified-save.ts" sample="verified-save"
export async function saveVerifiedText(windowId: string, text: string): Promise<boolean> {
  const filesystem = useFileSystem()
  const result = await useFileDialog(windowId).saveFile({
    suggestedName: 'notes.txt',
    verifyTargetVersion: true
  })
  if (!result) return false
  await filesystem.writeTextFile(result.file, text, {
    overwrite: result.overwrite,
    expectedVersion: result.expectedVersion,
    writeId: crypto.randomUUID()
  })
  return true
}
~~~

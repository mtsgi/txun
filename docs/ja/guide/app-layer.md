---
title: "アプリ Layer の作成と配布"
description: "アプリの登録、ウィンドウの実装、別のホストでのパッケージ検証を行います。"
order: 40
---

# アプリ Layer の作成と配布

<a name="create"></a>

## 作成と登録

`app/components/apps/YourApp.vue` を置いて `windowId: string` を props で受け取ります。`Apps` プレフィックス付きでグローバルコンポーネントを登録し、`AppMeta.component` と名前を揃えます。`app/plugins/register-your-app.ts` で固有 ID、`apps.*` のラベルキー、Lucide アイコン、既定ウィンドウサイズを指定し、`useDesktopStore().registerApp` を呼びます。日英両方のロケールファイルを追加してください。[最小例](../cookbook/minimal-app.md)を参照できます。

<a name="distribution"></a>

## パックと導入

パッケージ名、バージョン、peer dependencies、`files` を設定します。ライセンス、README、Nuxt 設定、アプリのソース、メッセージ、必要な生成物を含めます。パックを確認し、別の Nuxt ホストに tarball を導入します。`extends` に Core とアプリを追加し、ランチャー登録を確認します。Developer Docs には同じソース版の Core tarball を使用します。

<a name="lifecycle"></a>

## ウィンドウのライフサイクル

非同期処理や購読はコンポーネントのスコープで管理し、破棄時に解除します。Intent 受信を宣言するウィンドウは最小化や非表示のデスクトップへの移動後もインスタンスを維持します。その他のウィンドウはデスクトップ切替で unmount されることがあります。閉じた後も必要な設定やユーザーデータは永続化します。ウィンドウの再利用は[ウィンドウ API](../api/windows.md#lifecycle)を参照してください。

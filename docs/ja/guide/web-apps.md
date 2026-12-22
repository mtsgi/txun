---
id: guide/web-apps
title: Web アプリの登録と実行
description: TxunOS 内部の独立 Web アプリ登録、Web App Manifest 対応、ランチャー・タスクバー統合、スコープ制約、共有サイトストレージ、Settings での管理を解説します。
section: guide
order: 13
keywords:
  - Web Apps
  - Web App Manifest
  - Launcher
  - Taskbar
  - Settings
  - AppStorageDescriptor
  - registerApp
  - shared storage
---

<a id="overview"></a>
## TxunOS 内部の独立 Web アプリとは

Browser で開いているローカル Web サイトまたは外部 Web サイトを、**TxunOS 内部の独立アプリ**としてランチャー・タスクバーへ登録し、アドレスバーやタブバーを省いた専用ウィンドウで起動できます。

> [!IMPORTANT]
> この機能はホスト OS（Windows / macOS / Android / iOS）へネイティブ PWA をインストールする仕組みではありません。TxunOS デスクトップ内でのみ動作する動的アプリ登録であり、実行環境は Browser の隔離サンドボックスを再利用します。

<a id="registration-and-manifest"></a>
## 登録方法と Web App Manifest

アドレスバーの「Web アプリとして登録」ボタンまたはメニューから登録ダイアログを開きます。同一サイト（正規化した `siteId`）に対する重複登録は原則避け、既存登録がある場合は更新モードとして編集できます。

- **Web App Manifest 自動取得**: ローカルサイトの `manifest.webmanifest` / `manifest.json`（HTML の `<link rel="manifest">` またはルート直下）および HTML メタデータから以下を読み取ります。
  - `name` / `short_name`
  - `description`
  - `start_url`
  - `scope`
  - `theme_color`（安全な `#RGB` / `#RRGGBB` 形式のみ採用）
  - `icons`（安全な画像 Data URL へ変換。サイズ上限あり）
- **手動登録・編集**: Manifest を持たないサイトや、CORS 制約で取得できない外部サイトでも、アプリ名・説明・アイコン・開始 URL・スコープ・テーマ色を手動入力して登録できます。
- **権限の自動付与禁止**: Manifest の記載内容に基づいて JavaScript、外部通信、カメラ・マイク等の権限を自動許可することは一切ありません。

<a id="window-launcher-taskbar"></a>
## 独立ウィンドウ・ランチャー・タスクバー

登録された Web アプリは、Core の汎用動的アプリ登録基盤（[`useDesktopStore().registerApp()`](../api/window-manager.md#desktop-store)）を通じて `origin: 'dynamic'`, `appType: 'web-app'` として登録されます。

- **ランチャーと Spotlight**: 標準アプリと同様にランチャー一覧・フォルダ整理・検索から起動できます。
- **タスクバーピン留め**: タスクバーへのピン留め状態は `useDesktopStore().pinnedAppIds` を唯一の正本とし、右クリックメニュー・Browser 設定・Settings の「アプリ」画面のすべてが同じ状態を参照します。
- **組み込みアプリ保護**: 動的アプリの ID は `webapp:<uuid>` 形式で衝突を防ぎ、組み込みアプリを上書きまたは削除できないよう Core 側で保護します。
- **Browser 非依存の Core 拡張**: `@txun/core` と `@txun/settings` は `@txun/browser` に依存しない契約（[`AppStorageDescriptor`](../api/window-manager.md#desktop-store)）で連携するため、他の Layer でも同じ仕組みを再利用できます。

```ts title="Core 汎用動的アプリ登録の例" sample="dynamic-app-registration"
/** Core の汎用動的アプリ登録とタスクバーピン留め（Browser 非依存）。 */
export function registerCustomDynamicApp(scopeKey: string) {
  const desktop = useDesktopStore()

  const stopHookDispose = registerStorageStopHook(async (scopeId) => {
    if (scopeId !== scopeKey) return true
    // 共有スコープ削除前に独自の進行中セッションを安全に停止
    return true
  })

  desktop.registerApp({
    id: 'dynamic:sample-tool',
    origin: 'dynamic',
    appType: 'web-app',
    name: 'Sample Tool',
    nameKey: '',
    icon: 'i-lucide-app-window',
    themeColor: '#0ea5e9',
    component: 'AppsSampleTool',
    defaultWidth: 840,
    defaultHeight: 600,
    multiInstance: true,
    category: 'utility',
    storage: {
      storageKey: scopeKey,
      shared: true,
      canClearData: true,
      canDeleteDataOnUnregister: true,
      clearData: targetDesktop => resetStorageScope(targetDesktop, scopeKey, ['dynamic:sample-tool']),
      unregister: async ({ deleteSiteData }) => {
        if (deleteSiteData) {
          const cleared = await resetStorageScope(desktop, scopeKey, ['dynamic:sample-tool'])
          if (!cleared) return false
        }
        desktop.unregisterApp('dynamic:sample-tool')
        stopHookDispose()
        return true
      }
    }
  }, { replace: true })

  desktop.pinAppToTaskbar('dynamic:sample-tool')
}
```

<a id="scope-and-navigation"></a>
## スコープ検証とナビゲーション制約

`start_url` と `scope` は登録時およびナビゲーション時に検証されます。

- **ローカル Web アプリの開始ページと SPA エントリー**: `start_url` のパスが明示的な HTML ファイル（例: `/app.html`）の場合はその HTML を、仮想ルート（例: `/dashboard`）の場合は同一サイトの登録済みプロジェクトの `entryPage`（未登録時は `/index.html`）を SPA フォールバック用のエントリー HTML として独立保持します。これにより SPA モードのローカル Web アプリで仮想ルートを直接開始ページに指定した場合や再読み込み時にも正しく起動します。
- **ローカル Web アプリのスコープ外遷移**: サイト内リンクや History API 遷移が設定済み `scope` の外へ出る場合、または外部 `http(s)://` URL への遷移が発生した場合、独立ウィンドウはページを切り替えず**スコープ外バナー**を表示し、TxunOS 内の通常 Browser タブで開く導線を提供します（ホストブラウザへの離脱は行いません）。
- **外部 Web アプリ**: 外部サイトは同一オリジン保護のため `allow-same-origin` なしの opaque sandbox iframe で動作します。そのため、iframe 内部で発生したリンククリックやリダイレクトによるクロスページ遷移は観測できません。外部 Web アプリのスコープ検証は `start_url` と TxunOS 起点の操作のみに適用され、その制約はサイト情報パネルに明示されます。

<a id="permissions-and-shared-storage"></a>
## サイト権限と共有ストレージ

Browser と独立 Web アプリは、同じサイト（同一 `siteId`）の**サイト権限**および**ローカル永続データ（[`window.txun.storage`](../api/browser-runtime.md#storage-bridge)）**を共有します。一方で、閲覧履歴とウィンドウ状態は分離されます（独立 Web アプリでの閲覧は Browser の閲覧履歴へ記録されません）。

- **4 状態の権限表示**: サイト情報ポップオーバーおよび Settings の「アプリ」画面では、各権限を「許可」「ブロック」「実行環境の制約により利用不可」「ホスト側の許可が必要」の 4 状態で区別して表示します。
- **共有ストレージの容量上限と排他制御**: 1 サイトあたりの永続ストレージ上限（1 キー最大 **2 MiB**・サイト合計 **16 MiB**・最大 **1,000 キー**）は、Browser タブ間・Browser と独立 Web アプリ間・複数ホストタブ間の並行書き込みを含め Web Locks（`storageLock`）による一体の排他処理で原子的に判定します。
- **重複計上の防止**: Settings のストレージ集計では `storageKey` 単位で重複排除するため、同一ローカルサイトが Browser と独立 Web アプリの双方で参照されていても二重計上しません。
- **安全な削除とタブ間排他**: サイトデータを削除するときは [`resetStorageScope`](../api/devices-storage.md#desktop-storage) と [`registerStorageStopHook`](../api/devices-storage.md#desktop-storage) により、全ブラウザタブで削除対象サイトへの新規起動・セッション復元・タブ複製・遷移を遮断し、起動中の Web アプリウィンドウと Browser ローカルセッションを終了ガード付きで停止してから消去します。終了ガードが拒否・キャンセルされた場合は一切削除しません。

<a id="settings-management"></a>
## Settings での管理と登録解除

Settings の「アプリ」ページでは、標準アプリと動的登録された Web アプリをバッジ・フィルターで区別して管理できます。

- **確認できる情報**: アプリ種別、対象サイト / 開始 URL、4 状態のサイト権限サマリー、タスクバーピン留め切替、論理ストレージ使用量。
- **登録解除**:
  - 実行中の該当 Web アプリウィンドウを終了ガード付きで閉じ、ランチャーフォルダおよびタスクバーピン留め（`pinnedAppIds`）から整合的に除去します。
  - ローカル Web アプリの解除時は「共有サイトデータを保持して解除」または「共有サイトデータも同時に削除」を選択できます。
  - **原本ファイルの保護**: サイトデータ削除や Web アプリ登録解除を行っても、OPFS 内蔵ドライブや外部マウント上の HTML・CSS・JS 原本ファイルは一切削除されません。
  - **保持されたデータ・未登録サイトデータの管理**: 登録解除時にデータ保持を選んだサイトや、一度も Web アプリ登録していないローカルサイトのデータも、Settings の追加ストレージ領域一覧および Browser 設定のサイト一覧から容量確認・個別削除できます。

実践的な作成から登録・管理までの手順は [ローカル Web アプリを作る](../cookbook/local-web-app.md#prepare-project) を参照してください。

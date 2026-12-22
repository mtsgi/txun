---
id: guide/local-web-development
title: ローカル Web 開発
description: OPFS・外部マウント上のローカル Web サイト実行、二重隔離サンドボックス仮想 HTTP エンジン、txun://local/ 仕様、ライブリロード、DevTools、制約を解説します。
section: guide
order: 12
keywords:
  - Browser
  - local web development
  - txun://local/
  - OPFS
  - ES Modules
  - SPA
  - Live Reload
  - DevTools
  - sandbox
---

<a id="overview"></a>
## 概要と隔離モデル

TxunOS Browser では、通常の外部 Web サイト閲覧タブと、OPFS 内蔵ドライブまたは外部マウント上のローカル Web サイト実行タブを同一ウィンドウ内に共存させられます。ローカル Web サイトの配信は、**二重ネストの opaque-origin サンドボックス**（`<iframe sandbox="allow-scripts" srcdoc>`）と **`MessageChannel` 仮想 HTTP エンジン**によって実現しています。

- **Service Worker による直接配信を採用しない理由**: 実ブラウザ（Chromium）検証により、`<iframe sandbox="allow-scripts">` は `allow-same-origin` を外すと opaque origin となり Service Worker の制御対象外になること、また `CSP: sandbox` 応答ヘッダ方式ではサブリソースが Service Worker を経由せずオフライン動作や隔離を安全に保証できないことが確認されたため、TxunOS 本体オリジン権限を一切与えない二重隔離構成を採用しています。
- **Service Worker 側の防御**: `public/sw.js` は仮想配信用プレフィックス（`/__txun_site/` および `/txun/__txun_site/`）への直接リクエストを `403 Forbidden`（`Cache-Control: no-store`）で拒否し、通常の OS アプリシェルキャッシュへ混入させません。
- **外部 Web サイトの隔離**: 外部サイト用 iframe には `allow-same-origin`、`allow-popups`、`allow-top-navigation`、`allow-downloads` を付与せず（`sandbox="allow-scripts allow-forms"`）、HTTP リダイレクトや JS 遷移による TxunOS 本体オリジンへの権限昇格を防止します。またホストブラウザへの転送、ポップアップ離脱、埋め込み制限回避プロキシは実装しません。

<a id="drives-and-projects"></a>
## OPFS・外部マウントとプロジェクト登録

ローカルサイトは、HTML ファイルの親フォルダまたは利用者が明示したプロジェクトフォルダを仮想ルートとして実行します。

- **OPFS 内蔵ドライブ・外部マウント対応**: Core の [`useFileSystem`](../api/filesystem.md#fileref-model) と `FileRef`（`{ mountId, path }`）を利用し、複数ファイルの読み込み、パス正規化、ルート境界チェック、パストラバーサル拒否を一貫して行います。外部マウントの権限が切れている場合は、再許可 UI を表示します。
- **任意のプロジェクト登録**: アドレスバー横のサイト情報ポップオーバーから、プロジェクト名・ルートフォルダ・開始ページ・配信モード（Static / SPA）・ライブリロード設定を Browser のアプリストレージに保存できます。利用者の原本フォルダに設定ファイルを勝手に生成することはありません。
- **一時プレビューと起動導線**: プロジェクト登録を行わなくても、ホーム画面・メニュー・Text Editor・Files・Terminal からの Intent 経由で HTML ファイルやフォルダを直接実行できます。HTML ファイルの既定オープン先（Text Editor）やフォルダの既定オープン先（Files）は維持され、Browser は低優先度候補として選択できます。

<a id="virtual-url"></a>
## `txun://local/` アドレス仕様

ローカルサイトの仮想アドレスは次の形式で正規化・表現されます。

```text
txun://local/<encodedMountId>/<encodedRootSegments...>/~/<encodedPagePath>[?query][#hash]
```

- 仮想ルートとサイト内ページの境界は予約区切り `/~/` で明示します。
- フォルダ名・ファイル名に空白、Unicode、パーセント記号（`%`）、文字としてのチルダ（`~`）が含まれる場合でも、`~` を `%7E` に符号化することでルートとページ境界を一意に復元できます。
- 複数回のパーセントデコードやバックスラッシュ・`..` によるルート外アクセスはすべて拒否されます。
- ルート直下に `index.html` がある場合はディレクトリ要求を `/index.html` へ解決し、存在しないパスは仮想 `404` を返します。

<a id="assets-and-esm"></a>
## HTML・CSS・JavaScript・ES Modules

仮想 HTTP エンジンは成熟したパーサーライブラリを組み合わせて、ルート配下の資産をオンデマンドに解決します。

- **HTML**: ネットワークアクセスやブラウザ DOM インスタンス化を一切行わない純粋 JS HTML5 パーサー（`parse5`）で解析します。サンドボックス構築前の親コンテキスト解析段階で外部通信が発生せず、`<base>`・`<meta http-equiv="content-security-policy|refresh">`・リソースヒント（`preload` / `modulepreload` / `prefetch` / `dns-prefetch` / `preconnect` / `icon` / `manifest`）・ネスト iframe／プラグイン要素の参照、および未許可オリジンの外部リソース参照を除去・遮断します。さらに信頼済みブートストラップはユーザー由来 `<head>` / `<body>` より先頭に配置して初期化を完了させ、JavaScript 権限がブロックされている場合は `<script>` と `on*` 属性を完全に除去し `script-src 'none'` で純粋な静的表示に切り替えます。
- **CSS**: `postcss` と `postcss-value-parser` により `@import` の再帰展開（循環防止・深さ上限あり）と `url(...)` 資産参照を解決します。
- **JavaScript / ES Modules**: `acorn` AST により静的 `import`・`export ... from`・循環依存・再エクスポート・`import.meta.url`・動的 `import()` 分割チャンクを書き換え、初期 Import Map とオンデマンド Blob URL ローダーで実行します。
- **ローカル `fetch` / `XMLHttpRequest`**: 相対パス・サイトルート相対パスを `MessageChannel` RPC 経由で仮想 HTTP エンジンへ転送し、MIME タイプや 404 を正確に返します。

<a id="static-and-spa"></a>
## 静的サイトモード・SPA モード・Vite ビルド済みアプリ

配信モードはサイト単位で切り替えられます。また、仮想セッションは**サイトのエントリー HTML（`entryPage`）**と**現在表示している仮想パス（`pagePath`）**を独立して管理します。

- **Static モード**: 要求パスに対応する実ファイル（またはディレクトリ直下の `index.html`）のみを返し、存在しないパスはすべて `404` を返します。
- **SPA モード**: ページ遷移要求（HTML ナビゲーション）に限り、対象ファイルが存在しない場合にサイトの正しいエントリー HTML（登録済みプロジェクトでは設定された `entryPage`、未登録サイトでは保持している開始 HTML または既定の `/index.html`）へフォールバックします。タブ複製・ウィンドウ間移動・セッション復元・独立 Web アプリ起動時にもエントリーページが維持されるため、存在しない仮想ルートの直接起動・再読み込み・戻る／進むが正しく動作します。
- **SPA フォールバック後の相対資産解決と 404 保護**: SPA フォールバック後の HTML／CSS／JS／動的 `fetch`・`XHR` の相対リソース解決は、仮想ルートではなく実際に配信されたエントリー HTML のパスを基準に行います。`.js`・`.css`・`.json`・画像・フォントなど明示的な資産拡張子や非ナビゲーション要求が欠落した場合は、SPA モードでも必ず `404` を返します。
- **ビルド済みフロントエンド**: Vite でビルドした Vue・React 等のフロントエンド（静的/動的分割チャンク、`import.meta.url` 資産、ハッシュルーティング、History API ルーティング）に対応します。Node.js サーバー、SSR、ビルドサーバーの実行は対象外です。

> [!NOTE]
> History API（`history.pushState` / `replaceState`）は仮想ロケーションとタブ履歴・アドレスバーを同期します。実際のホスト URL バーや `window.location` とは完全互換ではないため、仮想パスは [`window.txun.location`](../api/browser-runtime.md#location-and-lifecycle) または SPA ルーター経由で参照してください。

<a id="livereload-and-devtools"></a>
## ライブリロードと DevTools

- **ライブリロード**: Core ファイルシステムの変更通知（`useFileSystem().subscribe`）を購読し、対象ルート配下の保存済みファイル変更をデバウンス（250ms）して自動再読み込みします。タブまたはウィンドウが非表示のときは更新を保留し、再表示時にまとめて反映します。サイト単位の ON/OFF に対応し、タブ終了・ルート変更時に購読を解除します（HMR は対象外）。ホスト OS 側ツールによる外部マウントの直接編集は自動通知されないため手動再読み込みを使用してください。
- **DevTools**: ローカルサイト実行時に開閉・リサイズ可能なパネル（狭いウィンドウでは全面パネル）を提供します。
  - **Console**: `log` / `info` / `warn` / `error` / 未捕捉例外の記録、レベル絞り込み、検索（上限 500 件のリングバッファ）。
  - **Network**: 観測可能なローカル・外部リクエスト URL、ステータス、所要時間、404、権限ブロック記録（上限 500 件）。
  - **Application**: サイト権限の 4 状態一覧と [`window.txun.storage`](../api/browser-runtime.md#storage-bridge) の閲覧・個別削除・全削除。
  - **Device**: モバイル / タブレット / 任意の幅・高さ指定によるレスポンシブプレビュー。
- 外部 Web タブの内部 DOM・Console・Network は観測せず、DOM/CSS インスペクターや JS ブレークポイントは対象外です。

<a id="offline-and-limits"></a>
## オフライン実行・ダウンロード・制約

- **オフライン動作**: OS シェルと `/_nuxt/` 資産が Service Worker にキャッシュされていれば、OPFS 上のローカルサイトと登録済みローカル Web アプリは完全オフラインで実行できます。
- **安全なダウンロード（Core FS 統合）**: Browser のダウンロードは既定保存先 `txunos-default:/Downloads` へ `ReadableStream` で直接ストリーミング保存します（全チャンクのメモリ蓄積なし）。同名ファイルが存在する場合は既存ファイルを保護して連番付き別名（`name (1).ext`）で保存し、並行ダウンロード競合・キャンセル・通信失敗・書き込み失敗時にも既存ファイルを破損させません。明示的な上書きが必要な場合は Core 共通ダイアログで確認します。
- **単一 HTML フォールバック**: 仮想配信が利用できない環境（または設定でフォールバックを優先した場合）は、安全性を確認済みの単一 HTML プレビュー（[`IsolatedHtmlPreview`](../api/components.md#isolated-html-preview)）へフォールバックします。隔離自体を保証できない環境では実行を拒否します。
- **Web 標準 API との差異・既知の制約**:

| 機能領域 | ローカルサイト（二重 opaque サンドボックス） | 外部 Web サイト（opaque iframe） |
| --- | --- | --- |
| 現在の URL・タイトル・履歴 | 仮想ロケーションと完全同期 | 初期 URL のみ把握可能。内部遷移 URL・タイトル・読込成否は観測不可 |
| 永続データ | [`window.txun.storage`](../api/browser-runtime.md#storage-bridge)（サイト単位・合計 16 MiB・Browser/Web App 共有） | opaque origin により Cookie/IndexedDB 遮断・TxunOS から管理不可 |
| 外部ネットワーク通信 | 初期状態すべて拒否。`parse5` 解析段階と CSP の両方で完全オリジン許可リスト強制（302 リダイレクト先含む） | ホストブラウザの iframe 通信仕様に従う |
| カメラ・マイク | opaque origin 制約によりブラウザが `SecurityError` で拒否（利用不可と明示） | ホスト許可および非 opaque 制約に依存（ホスト側の許可が必要と明示） |
| ファイル選択・ダウンロード | [`window.txun.files`](../api/browser-runtime.md#files-bridge) および Browser ダウンロード（既存ファイル保護・ストリーミング保存） | iframe 内部のファイル選択・ダウンロードは介入不可 |
| 自動休止保護 | 入力・メディア再生検知と設定可能な自動休止に対応 | 内部状態を判定不能なため常に状態保持を優先（自動休止対象外） |

独立ウィンドウとしての登録・タスクバーピン留め・共有ストレージ管理については [Web アプリの登録と実行](./web-apps.md#overview)、ランタイム API の詳細は [Browser ランタイム API](../api/browser-runtime.md#overview)、実践チュートリアルは [ローカル Web アプリを作る](../cookbook/local-web-app.md#prepare-project) を参照してください。

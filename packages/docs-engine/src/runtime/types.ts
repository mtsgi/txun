/** サポートするドキュメント言語コード。 */
export type DocsLocale = 'ja' | 'en'

/** ドキュメントの 3 部構成セクション。 */
export type DocsSectionId = 'guide' | 'api' | 'cookbook'

/** ページ内の見出し項目。 */
export interface DocsHeading {
  /** 安定したアンカー ID（`#` なし）。 */
  id: string
  /** 見出しテキスト。 */
  text: string
  /** 見出しレベル（2 または 3）。 */
  level: 2 | 3
}

/** Markdown 内に現れるコードブロックのメタデータ。 */
export interface DocsCodeBlockMeta {
  /** コードブロック識別子（ページ内連番）。 */
  id: string
  /** 言語名（例: `'ts'`, `'vue'`, `'bash'`）。 */
  lang: string
  /** 任意のファイル名・タイトル。 */
  title?: string
  /** 検証用サンプル ID（`sample="..."` 指定時）。 */
  sample?: string
  /** ワンクリックコピー用の生コード。 */
  code: string
}

/** ページ単位のメタデータ（一覧・ナビ・パンくず用）。 */
export interface DocsPageSummary {
  /** 言語間で共通のページ ID（例: `'guide/getting-started'`）。 */
  id: string
  /** セクション識別子。 */
  section: DocsSectionId
  /** セクション内の表示順。 */
  order: number
  /** ページタイトル。 */
  title: string
  /** ページ概要（SEO description 兼用）。 */
  description: string
  /** 検索補助キーワード。 */
  keywords: string[]
  /** 関連付ける自動生成 API グループ ID（API リファレンス用）。 */
  apiGroup?: string
}

/** ビルド済みの 1 ページ分の描画データ。 */
export interface DocsPage extends DocsPageSummary {
  /** 言語コード。 */
  locale: DocsLocale
  /** ビルド時変換済み HTML（コードハイライト済み）。 */
  html: string
  /** ページ内見出し一覧（目次・検索・アンカー検証用）。 */
  headings: DocsHeading[]
  /** コピー機能用のコードブロック一覧。 */
  codeBlocks: DocsCodeBlockMeta[]
  /** リポジトリ内の原本 Markdown パス。 */
  sourcePath: string
}

/** セクション単位のナビゲーション情報。 */
export interface DocsNavSection {
  id: DocsSectionId
  pages: DocsPageSummary[]
}

/** 全ページのカタログとナビゲーション構造。 */
export interface DocsCatalog {
  version: string
  commit: string
  commitFull: string
  generatedAt: string
  contentHash: string
  locales: DocsLocale[]
  sections: Record<DocsLocale, DocsNavSection[]>
  pagesById: Record<DocsLocale, Record<string, DocsPageSummary>>
}

/** 自動生成 API シンボルの種別。 */
export type DocsApiSymbolKind
  = | 'composable'
    | 'store'
    | 'function'
    | 'interface'
    | 'type'
    | 'class'
    | 'constant'
    | 'component'

/** 関数・メソッド引数またはコンポーネント Props の 1 項目。 */
export interface DocsApiParam {
  name: string
  type: string
  optional: boolean
  defaultValue?: string
  description: Record<DocsLocale, string>
}

/** インターフェース・ストア・オブジェクトのメンバー項目。 */
export interface DocsApiMember {
  name: string
  kind: 'property' | 'method' | 'prop' | 'emit' | 'expose'
  type: string
  optional: boolean
  description: Record<DocsLocale, string>
}

/** TypeScript / TSDoc / Vue SFC から自動生成した公開 API シンボル。 */
export interface DocsApiSymbol {
  /** ページ内アンカーに使う安定した小文字 ID。 */
  anchor: string
  /** エクスポート名・コンポーネント名。 */
  name: string
  /** シンボル種別。 */
  kind: DocsApiSymbolKind
  /** 整形済みシグネチャ（ビルド時ハイライト HTML 付き）。 */
  signature: string
  /** Shiki でハイライト済みのシグネチャ HTML。 */
  signatureHtml: string
  /** 日英説明文。 */
  summary: Record<DocsLocale, string>
  /** 引数一覧（関数・コンポーザブル用）。 */
  params: DocsApiParam[]
  /** 戻り値型（関数・コンポーザブル用）。 */
  returnType?: string
  /** 戻り値の説明（日英）。 */
  returns?: Record<DocsLocale, string>
  /** プロパティ・アクション・コンポーネント Props 等。 */
  members: DocsApiMember[]
  /** リポジトリ内ソースパスと行番号。 */
  source: {
    file: string
    line: number
  }
}

/** API グループ（1 つの API リファレンスページに対応）。 */
export interface DocsApiGroup {
  id: string
  title: Record<DocsLocale, string>
  description: Record<DocsLocale, string>
  symbols: DocsApiSymbol[]
}

/** 全 API グループをまとめた共有データ（`api.json`）。 */
export interface DocsApiBundle {
  version: string
  commit: string
  contentHash: string
  groups: Record<string, DocsApiGroup>
}

/** 全文検索インデックスの 1 エントリ（ページ・見出し・API シンボル単位）。 */
export interface DocsSearchEntry {
  /** 一意なエントリ ID。 */
  id: string
  /** 対象ページ ID。 */
  pageId: string
  /** セクション識別子。 */
  section: DocsSectionId
  /** ページタイトル。 */
  pageTitle: string
  /** 見出しテキストまたは API シンボル名。 */
  heading: string
  /** 該当見出しへのアンカー ID（ページ先頭なら空文字）。 */
  anchor: string
  /** API シンボル検索時のシンボル名。 */
  apiSymbol?: string
  /** API シンボル種別。 */
  apiKind?: DocsApiSymbolKind
  /** 検索対象キーワード。 */
  keywords: string[]
  /** 該当セクションのプレーンテキスト本文。 */
  body: string
}

/** 言語別のビルド時検索インデックス（`search-{locale}.json`）。 */
export interface DocsSearchIndex {
  locale: DocsLocale
  contentHash: string
  entries: DocsSearchEntry[]
}

/** クライアント検索の 1 件分の結果。 */
export interface DocsSearchResult {
  entry: DocsSearchEntry
  score: number
  snippet: string
  matchedIn: ('api' | 'title' | 'heading' | 'keywords' | 'body')[]
}

/** マニフェスト内の個別アセット定義。 */
export interface DocsManifestAsset {
  /** `developer-docs/` からの相対パス。 */
  path: string
  /** アセット種別。 */
  kind: 'catalog' | 'api' | 'search' | 'page'
  /** 言語（ページ・検索インデックス時）。 */
  locale?: DocsLocale
  /** ページ ID（ページ時）。 */
  pageId?: string
  /** バイトサイズ。 */
  bytes: number
  /** SHA-256 先頭 16 桁。 */
  sha256: string
}

/** `developer-docs/manifest.json` の形式。 */
export interface DocsManifest {
  schemaVersion: 1
  version: string
  commit: string
  commitFull: string
  generatedAt: string
  contentHash: string
  locales: DocsLocale[]
  totalBytes: number
  assets: DocsManifestAsset[]
}

/** `txun://docs/...` 解析結果。 */
export interface ParsedDocsUrl {
  /** 正規化済みのページ ID（ルート時は空文字）。 */
  pageId: string
  /** `#` を除いたアンカー ID（未指定時は空文字）。 */
  anchor: string
  /** 明示的にロケール接頭辞が付いていた場合の言語コード。 */
  locale?: DocsLocale
}

/** オフライン同期・閲覧モードの状態。 */
export type DocsOfflinePhase
  = | 'idle'
    | 'checking'
    | 'downloading'
    | 'verifying-runtime'
    | 'offline-ready'
    | 'online-only'
    | 'updating'
    | 'error'

/** オフライン準備完了とならない理由。 */
export type DocsOfflineUnavailableReason
  = | 'no-service-worker'
    | 'cache-api-unavailable'
    | 'runtime-assets-unverified'

/** オフライン同期の進捗スナップショット。 */
export interface DocsSyncProgress {
  phase: DocsOfflinePhase
  completedAssets: number
  totalAssets: number
  bytesLoaded: number
  bytesTotal: number
  currentAsset?: string
  offlineReady: boolean
  isOffline: boolean
  offlineUnavailableReason?: DocsOfflineUnavailableReason
  activeVersion?: {
    version: string
    commit: string
    contentHash: string
    generatedAt: string
  }
  errorMessage?: string
}

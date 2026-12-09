/** 同じページ ID と見出し ID を共有する文書の言語。 */
export type DocsLocale = 'ja' | 'en'
export type DocsSectionId = 'guide' | 'api' | 'cookbook'
export type DocsText = Record<DocsLocale, string>

/** 表示と検索で共有する文書内の位置。 */
export interface DocsLocation {
  pageId: string
  anchor?: string
}

export interface DocsHeading {
  id: string
  title: string
  depth: number
}

export interface DocsPageSummary {
  id: string
  title: string
  description: string
  category: DocsSectionId | null
  order: number
  apiGroup?: string
}

export interface DocsPage extends DocsPageSummary {
  headings: DocsHeading[]
  html: string
  code: string[]
}

export interface DocsNavSection {
  id: DocsSectionId
  pages: DocsPageSummary[]
}

export type DocsApiSymbolKind = 'composable' | 'store' | 'function' | 'interface' | 'type' | 'class' | 'constant' | 'component'

export interface DocsApiParam {
  name: string
  type: string
  optional: boolean
  defaultValue?: string
  description: DocsText
}

export interface DocsApiMember {
  name: string
  type: string
  kind: 'property' | 'method' | 'prop' | 'emit' | 'expose'
  optional: boolean
  description: DocsText
}

export interface DocsApiSymbol {
  anchor: string
  name: string
  kind: DocsApiSymbolKind
  signature: string
  signatureHtml: string
  summary: DocsText
  params: DocsApiParam[]
  returnType?: string
  returns: DocsText
  members: DocsApiMember[]
  source: { file: string, line: number }
}

export interface DocsApiGroup {
  id: string
  title: DocsText
  description: DocsText
  symbols: DocsApiSymbol[]
}

export interface DocsEdition {
  pages: DocsPage[]
  search: string
}

interface DocsBundleContent {
  commit: string
  version: string
  editions: Record<DocsLocale, DocsEdition>
}

export type DocsBundle
  = | (DocsBundleContent & { schema: 1, api?: undefined })
    | (DocsBundleContent & { schema: 2, api: Record<string, DocsApiGroup> })

export interface DocsManifest {
  schema: 1
  digest: string
  bytes: number
}

/** 同じページ ID と見出し ID を共有する文書の言語。 */
export type DocsLocale = 'ja' | 'en'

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

export interface DocsPage {
  id: string
  title: string
  description: string
  category: 'guide' | 'api' | 'cookbook' | null
  order: number
  headings: DocsHeading[]
  html: string
  code: string[]
}

export interface DocsEdition {
  pages: DocsPage[]
  search: string
}

export interface DocsBundle {
  schema: 1
  commit: string
  version: string
  editions: Record<DocsLocale, DocsEdition>
}

export interface DocsManifest {
  schema: 1
  digest: string
  bytes: number
}

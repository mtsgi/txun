import type {
  DocsApiBundle,
  DocsLocale,
  DocsSearchEntry,
  DocsSearchIndex
} from '../runtime/types.ts'
import type { RenderedMarkdownResult } from './markdown.ts'

/**
 * 言語ごとのページセクション見出しおよび自動生成 API シンボルから
 * クライアントサイド全文検索インデックスを構築する。
 */
export function buildSearchIndex(options: {
  locale: DocsLocale
  contentHash: string
  renderedPages: readonly RenderedMarkdownResult[]
  apiBundle: DocsApiBundle
}): DocsSearchIndex {
  const { locale, contentHash, renderedPages, apiBundle } = options
  const entries: DocsSearchEntry[] = []

  for (const rendered of renderedPages) {
    const { page, searchSections } = rendered

    // ページ概要エントリ（ページ先頭）
    const introSection = searchSections.find(s => s.anchor === '')
    entries.push({
      id: `${page.id}::root`,
      pageId: page.id,
      section: page.section,
      pageTitle: page.title,
      heading: page.title,
      anchor: '',
      keywords: page.keywords,
      body: [page.description, introSection?.body ?? ''].filter(Boolean).join(' ')
    })

    // 各 H2/H3 見出しセクションエントリ（該当見出しへの直接移動対応）
    for (const section of searchSections) {
      if (!section.anchor) continue
      entries.push({
        id: `${page.id}#${section.anchor}`,
        pageId: page.id,
        section: page.section,
        pageTitle: page.title,
        heading: section.heading,
        anchor: section.anchor,
        keywords: page.keywords,
        body: section.body
      })
    }

    // ページに紐づく自動生成 API シンボルを個別エントリとして登録
    if (page.apiGroup) {
      const group = apiBundle.groups[page.apiGroup]
      if (group) {
        for (const symbol of group.symbols) {
          const memberNames = symbol.members.map(m => m.name)
          const paramNames = symbol.params.map(p => p.name)
          const summaryText = symbol.summary[locale] || symbol.summary.en || symbol.summary.ja || ''
          const bodyParts = [
            summaryText,
            symbol.signature,
            ...symbol.params.map(p => `${p.name} ${p.description[locale] ?? ''}`),
            ...symbol.members.map(m => `${m.name} ${m.description[locale] ?? ''}`)
          ]
          entries.push({
            id: `${page.id}#api:${symbol.anchor}`,
            pageId: page.id,
            section: page.section,
            pageTitle: page.title,
            heading: symbol.name,
            anchor: symbol.anchor,
            apiSymbol: symbol.name,
            apiKind: symbol.kind,
            keywords: [...page.keywords, symbol.kind, ...paramNames, ...memberNames],
            body: bodyParts.filter(Boolean).join(' ')
          })
        }
      }
    }
  }

  return {
    locale,
    contentHash,
    entries
  }
}

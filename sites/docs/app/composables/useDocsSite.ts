import catalogJson from '@docs-generated/catalog.json'
import apiJson from '@docs-generated/api.json'
import pagesJaJson from '@docs-generated/pages-ja.json'
import pagesEnJson from '@docs-generated/pages-en.json'
import type {
  DocsApiBundle,
  DocsCatalog,
  DocsLocale,
  DocsPage,
  DocsPageSummary,
  DocsSearchIndex
} from '@docs-engine-runtime/types'

const catalog = catalogJson as unknown as DocsCatalog
const apiBundle = apiJson as unknown as DocsApiBundle
const pagesMap: Record<DocsLocale, Record<string, DocsPage>> = {
  ja: pagesJaJson as unknown as Record<string, DocsPage>,
  en: pagesEnJson as unknown as Record<string, DocsPage>
}

const searchIndexCache = new Map<DocsLocale, DocsSearchIndex>()

/** 外部ドキュメントサイト向けに事前生成済みデータと検索インデックスを提供するコンポーザブル。 */
export function useDocsSite() {
  function isValidLocale(value: string): value is DocsLocale {
    return value === 'ja' || value === 'en'
  }

  function getPage(locale: DocsLocale, pageId: string): DocsPage | null {
    const cleanId = pageId.replace(/^\/+|\/+$/g, '')
    return pagesMap[locale][cleanId] ?? null
  }

  function getFlatPages(locale: DocsLocale): DocsPageSummary[] {
    return catalog.sections[locale].flatMap(section => section.pages)
  }

  function getSiblings(locale: DocsLocale, pageId: string): { prev: DocsPageSummary | null, next: DocsPageSummary | null } {
    const list = getFlatPages(locale)
    const idx = list.findIndex(item => item.id === pageId)
    if (idx === -1) return { prev: null, next: null }
    return {
      prev: list[idx - 1] ?? null,
      next: list[idx + 1] ?? null
    }
  }

  async function loadSearchIndex(locale: DocsLocale): Promise<DocsSearchIndex | null> {
    if (import.meta.server) return null
    const cached = searchIndexCache.get(locale)
    if (cached) return cached
    const res = await fetch(`/docs-data/search-${locale}.json`)
    if (!res.ok) return null
    const parsed = await res.json() as DocsSearchIndex
    searchIndexCache.set(locale, parsed)
    return parsed
  }

  return {
    catalog,
    apiBundle,
    isValidLocale,
    getPage,
    getFlatPages,
    getSiblings,
    loadSearchIndex
  }
}

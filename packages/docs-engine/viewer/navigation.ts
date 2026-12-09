import type { DocsBundle, DocsHeading, DocsLocale, DocsLocation, DocsNavSection, DocsPage } from './types'

export const defaultPageId = 'guide/getting-started'

/** 選択中の言語の生成済みページを、掲載順のナビゲーションにする。 */
export function docsSections(bundle: DocsBundle, locale: DocsLocale): DocsNavSection[] {
  return (['guide', 'api', 'cookbook'] as const).map(id => ({
    id,
    pages: bundle.editions[locale].pages.filter(page => page.category === id)
  }))
}

/** 記事と API シンボルを同じアンカー一覧で扱う。 */
export function docsHeadings(bundle: DocsBundle, page: DocsPage, locale: DocsLocale): DocsHeading[] {
  const group = page.apiGroup && bundle.api?.[page.apiGroup]
  if (!group) return page.headings
  return [
    ...page.headings,
    { id: 'api-symbols', title: locale === 'ja' ? '公開 API シンボル一覧' : 'Public API Symbols', depth: 2 },
    ...group.symbols.map(symbol => ({ id: symbol.anchor, title: symbol.name, depth: 3 }))
  ]
}

/** バンドルの版に合わせて既存のトップ・ファイル操作リンクを解決する。 */
export function resolveDocsLocation(bundle: DocsBundle, location: DocsLocation): DocsLocation {
  if (bundle.schema === 1 && location.pageId === defaultPageId) return { pageId: 'index' }
  if (bundle.schema === 2 && location.pageId === 'index') return { pageId: defaultPageId }
  if (location.pageId === 'api/filesystem' && bundle.schema === 2 && location.anchor === 'operations') {
    return { ...location, anchor: 'usefilesystem' }
  }
  return location
}

/** 外部サイトで使う、末尾スラッシュ付きの正規 URL パス。 */
export function docsSitePath(locale: DocsLocale, pageId?: string, anchor?: string): string {
  return `/${locale}/${pageId ? pageId + '/' : ''}${anchor ? '#' + anchor : ''}`
}

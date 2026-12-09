import { docsSections, docsSitePath } from '@docs-engine-runtime/navigation'
import type { DocsBundle, DocsLocale, DocsPage } from '@docs-engine-runtime/types'
import generated from '#docs-bundle'

const catalog = generated as unknown as {
  schema: 2
  commit: string
  version: string
  api: NonNullable<DocsBundle['api']>
  digest: string
  editions: Record<DocsLocale, { pages: DocsPage[] }>
}

/** 公開サイトの言語を検証する。 */
export function isDocsLocale(value: unknown): value is DocsLocale {
  return value === 'ja' || value === 'en'
}

/** Nuxt の catch-all パラメーターを正規のページ ID に変換する。 */
export function docsPageId(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value.join('/') : value)?.replace(/^\/+|\/+$/g, '') ?? ''
}

/** 静的ビルドとクライアントナビゲーションで同じページを解決する。 */
export function findDocsPage(locale: DocsLocale, id: string): DocsPage | undefined {
  return catalog.editions[locale].pages.find(page => page.id === id)
}

/** 共通生成データからサイトのナビゲーションと前後ページを提供する。 */
export function useDocsSite() {
  const bundle: DocsBundle = {
    ...catalog,
    editions: {
      ja: { ...catalog.editions.ja, search: '' },
      en: { ...catalog.editions.en, search: '' }
    }
  }
  const sections = (locale: DocsLocale) => docsSections(bundle, locale)
  function getSiblings(locale: DocsLocale, pageId: string) {
    const pages = catalog.editions[locale].pages
    const index = pages.findIndex(page => page.id === pageId)
    return { prev: index > 0 ? pages[index - 1] : undefined, next: index >= 0 ? pages[index + 1] : undefined }
  }
  return { bundle, catalog, sections, getSiblings }
}

const indexes = new Map<DocsLocale, Promise<string>>()

/** 検索を開いた言語だけ、同じリリースの MiniSearch データを読み込む。 */
export function useDocsSiteSearch(locale: () => DocsLocale) {
  const toast = useToast()
  const open = ref(false)
  const index = ref<string | null>(null)
  const { app } = useRuntimeConfig()
  const base = app.baseURL.endsWith('/') ? app.baseURL : app.baseURL + '/'

  async function load(): Promise<void> {
    const language = locale()
    let pending = indexes.get(language)
    if (!pending) {
      pending = fetch(`${base}docs-data/search-${language}-${catalog.digest}.json`).then((response) => {
        if (!response.ok) throw new Error('Search index request failed')
        return response.text()
      }).catch((error: unknown) => {
        indexes.delete(language)
        throw error
      })
      indexes.set(language, pending)
    }
    try {
      const data = await pending
      if (language === locale()) index.value = data
    } catch {
      open.value = false
      toast.add({ color: 'error', title: language === 'ja' ? '検索データを取得できませんでした' : 'Could not load the search index' })
    }
  }

  function show(): void {
    open.value = true
    void load()
  }

  function keydown(event: KeyboardEvent): void {
    if ((!event.ctrlKey && !event.metaKey) || event.key.toLowerCase() !== 'k') return
    event.preventDefault()
    show()
  }

  watch(locale, () => {
    index.value = null
    if (open.value) void load()
  })
  onMounted(() => window.addEventListener('keydown', keydown))
  onUnmounted(() => window.removeEventListener('keydown', keydown))
  return { open, index, show }
}

/** canonical、言語対応 URL、共有用メタデータを同一オリジンから生成する。 */
export function useDocsSeo(input: () => { title: string, description: string, locale?: DocsLocale, pageId?: string }) {
  const { public: runtime } = useRuntimeConfig()
  const meta = computed(input)
  const absolute = (path: string) => new URL(path, runtime.siteUrl).href
  const canonical = () => absolute(meta.value.locale ? docsSitePath(meta.value.locale, meta.value.pageId) : '/')
  useHead(() => ({
    htmlAttrs: { lang: meta.value.locale ?? 'ja' },
    link: [
      { rel: 'canonical', href: canonical() },
      ...(['ja', 'en'] as const).map(locale => ({
        rel: 'alternate' as const, hreflang: locale, href: absolute(docsSitePath(locale, meta.value.pageId))
      })),
      { rel: 'alternate', hreflang: 'x-default', href: absolute(meta.value.pageId ? docsSitePath('en', meta.value.pageId) : '/') }
    ]
  }))
  useSeoMeta({
    title: () => meta.value.title,
    description: () => meta.value.description,
    ogTitle: () => meta.value.title,
    ogDescription: () => meta.value.description,
    ogUrl: canonical,
    ogType: () => meta.value.pageId ? 'article' : 'website',
    ogLocale: () => meta.value.locale === 'en' ? 'en_US' : 'ja_JP',
    twitterCard: 'summary'
  })
}

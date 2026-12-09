import type { DocsLocale, ParsedDocsUrl } from './types'

const DOCS_SCHEME = 'txun:'
const DOCS_HOST = 'docs'
const LOCALE_PREFIXES = new Set<DocsLocale>(['ja', 'en'])

/**
 * `txun://docs/<page-id>#<anchor>` 形式の内部 URL を厳密に解析する。
 * 不正 URL、別スキーム、別ホスト、パストラバーサルは undefined を返す。
 */
export function parseDocsUrl(rawUrl: string): ParsedDocsUrl | undefined {
  const trimmed = rawUrl.trim()
  if (!trimmed) return undefined

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return undefined
  }

  if (parsed.protocol.toLowerCase() !== DOCS_SCHEME) return undefined
  if (!trimmed.toLowerCase().startsWith('txun://')) return undefined
  if (parsed.hostname.toLowerCase() !== DOCS_HOST) return undefined
  if (parsed.port || parsed.username || parsed.password) return undefined

  // new URL() は `/../` を事前正規化するため、生文字列側のパスセグメントも検証する
  const afterScheme = trimmed.slice('txun://'.length)
  const rawPathStart = afterScheme.search(/[/?#]/)
  const rawPathPart = rawPathStart === -1 ? '' : afterScheme.slice(rawPathStart).split(/[?#]/, 1)[0] ?? ''

  let decodedRawPath: string
  let decodedPath: string
  let decodedHash: string
  try {
    decodedRawPath = decodeURIComponent(rawPathPart)
    decodedPath = decodeURIComponent(parsed.pathname)
    decodedHash = parsed.hash ? decodeURIComponent(parsed.hash.slice(1)) : ''
  } catch {
    return undefined
  }

  if (decodedRawPath.includes('\\') || decodedRawPath.includes('\0') || decodedPath.includes('\\') || decodedPath.includes('\0')) {
    return undefined
  }

  const unnormalizedSegments = decodedRawPath.split('/').filter(Boolean)
  if (unnormalizedSegments.some(segment => segment === '.' || segment === '..')) return undefined

  const rawSegments = decodedPath.split('/').filter(Boolean)
  if (rawSegments.some(segment => segment === '.' || segment === '..')) return undefined

  let locale: DocsLocale | undefined
  let segments = rawSegments
  const first = rawSegments[0]?.toLowerCase()
  if (first && LOCALE_PREFIXES.has(first as DocsLocale)) {
    locale = first as DocsLocale
    segments = rawSegments.slice(1)
  }

  const pageId = segments
    .map(segment => segment.replace(/\.md$/i, '').toLowerCase())
    .filter(Boolean)
    .join('/')

  return {
    pageId,
    anchor: decodedHash.trim(),
    ...(locale ? { locale } : {})
  }
}

/** ページ ID と任意のアンカーから標準 `txun://docs/...` URL を構築する。 */
export function buildDocsIntentUrl(pageId: string, anchor = ''): string {
  const cleanId = pageId.replace(/^\/+|\/+$/g, '')
  const cleanAnchor = anchor.replace(/^#/, '').trim()
  const base = cleanId ? `txun://docs/${cleanId}` : 'txun://docs/'
  return cleanAnchor ? `${base}#${encodeURIComponent(cleanAnchor)}` : base
}

/** 外部サイト用の言語付きパス（例: `/ja/guide/getting-started#installation`）を構築する。 */
export function buildDocsSitePath(locale: DocsLocale, pageId: string, anchor = ''): string {
  const cleanId = pageId.replace(/^\/+|\/+$/g, '')
  const cleanAnchor = anchor.replace(/^#/, '').trim()
  const base = cleanId ? `/${locale}/${cleanId}` : `/${locale}`
  return cleanAnchor ? `${base}#${encodeURIComponent(cleanAnchor)}` : base
}

/** 内部専用スキーム（`txun:` 等）が外部遷移へ流出しないよう判定する。 */
export function isInternalTxunUrl(rawUrl: string): boolean {
  return /^txun:/i.test(rawUrl.trim())
}

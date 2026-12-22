import { normalizeFsPath, splitFsPath } from '#layers/txunos-core/app/utils/filesystem-path'
import type { FileRef } from '#layers/txunos-core/app/utils/filesystem-types'
import type { SearchEngineId } from '../types/browser'
import type { SiteId, SiteKind } from '../types/site'
import { encodeVirtualSegment, resolveWithinRoot } from './path-security'

export const VIRTUAL_LOCAL_PREFIX = 'txun://local/'

/** 組み込み検索エンジンテンプレート。 */
export const SEARCH_ENGINES: Record<Exclude<SearchEngineId, 'custom'>, { label: string, template: string }> = {
  duckduckgo: { label: 'DuckDuckGo', template: 'https://duckduckgo.com/?q={query}' },
  google: { label: 'Google', template: 'https://www.google.com/search?q={query}' },
  bing: { label: 'Bing', template: 'https://www.bing.com/search?q={query}' },
  brave: { label: 'Brave Search', template: 'https://search.brave.com/search?q={query}' }
}

/** ローカルサイトの正規化済み識別子を生成する。 */
export function makeLocalSiteId(mountId: string, rootPath: string): SiteId {
  return `local:${mountId}:${normalizeFsPath(rootPath)}`
}

/** 外部サイトの正規化済みオリジン識別子を生成する。 */
export function makeExternalSiteId(rawUrl: string): SiteId | null {
  const origin = normalizeHttpOrigin(rawUrl)
  return origin ? `origin:${origin}` : null
}

/** `SiteId` から種別と対象情報を分解する。 */
export function parseSiteId(siteId: SiteId): { kind: 'local', mountId: string, rootPath: string } | { kind: 'external', origin: string } | null {
  if (siteId.startsWith('local:')) {
    const rest = siteId.slice('local:'.length)
    const colon = rest.indexOf(':')
    if (colon <= 0) return null
    const mountId = rest.slice(0, colon)
    const rootPath = normalizeFsPath(rest.slice(colon + 1))
    return { kind: 'local', mountId, rootPath }
  }
  if (siteId.startsWith('origin:')) {
    const origin = normalizeHttpOrigin(siteId.slice('origin:'.length))
    return origin ? { kind: 'external', origin } : null
  }
  return null
}

/** `http:` / `https:` の完全オリジン（ワイルドカード・パスなし）へ正規化する。 */
export function normalizeHttpOrigin(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed || trimmed.includes('*')) return null
  try {
    const url = new URL(trimmed)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (!url.hostname) return null
    return url.origin
  } catch {
    return null
  }
}

/** 指定 URL が TxunOS 本体のオリジンと同一か判定する。 */
export function isSameAsHostOrigin(rawUrl: string, hostOrigin?: string): boolean {
  const baseOrigin = hostOrigin ?? (typeof window !== 'undefined' ? window.location.origin : '')
  if (!baseOrigin) return false
  const targetOrigin = normalizeHttpOrigin(rawUrl)
  return Boolean(targetOrigin && targetOrigin === baseOrigin)
}

/**
 * 仮想ローカルアドレスを生成する。
 * 形式: `txun://local/<encodedMountId>[/<encodedRootSegments>]/~/<encodedPageSegments>[?query][#hash]`
 * ルート内のフォルダ名に `~` が含まれる場合は `%7E` としてエンコードし、境界区切り `/~/` と衝突させない。
 */
export function formatVirtualLocalUrl(
  rootRef: FileRef,
  pagePath = '/index.html',
  query = '',
  hash = ''
): string {
  const encodedMount = encodeVirtualSegment(rootRef.mountId, true)
  const rootSegments = splitFsPath(rootRef.path).map(seg => encodeVirtualSegment(seg, true))
  const normalizedPage = pagePath.startsWith('/') ? pagePath : `/${pagePath}`
  const trailingSlash = normalizedPage.length > 1 && normalizedPage.endsWith('/')
  const pageSegments = splitFsPath(normalizedPage).map(seg => encodeVirtualSegment(seg, false))
  const rootPart = rootSegments.length ? `/${rootSegments.join('/')}` : ''
  const pagePart = pageSegments.join('/') + (trailingSlash ? '/' : '')
  const cleanQuery = query ? (query.startsWith('?') ? query : `?${query}`) : ''
  const cleanHash = hash ? (hash.startsWith('#') ? hash : `#${hash}`) : ''
  return `${VIRTUAL_LOCAL_PREFIX}${encodedMount}${rootPart}/~/${pagePart}${cleanQuery}${cleanHash}`
}

/** 仮想ローカルアドレスを安全かつ可逆的に分解する。 */
export function parseVirtualLocalUrl(input: string): {
  rootRef: FileRef
  pagePath: string
  query: string
  hash: string
} | null {
  const trimmed = input.trim()
  if (!trimmed.toLowerCase().startsWith(VIRTUAL_LOCAL_PREFIX)) return null

  let rest = trimmed.slice(VIRTUAL_LOCAL_PREFIX.length)
  let hash = ''
  const hashIdx = rest.indexOf('#')
  if (hashIdx !== -1) {
    hash = rest.slice(hashIdx)
    rest = rest.slice(0, hashIdx)
  }
  let query = ''
  const queryIdx = rest.indexOf('?')
  if (queryIdx !== -1) {
    query = rest.slice(queryIdx)
    rest = rest.slice(0, queryIdx)
  }

  const markerIdx = rest.indexOf('/~/')
  let head: string
  let tail: string
  if (markerIdx !== -1) {
    head = rest.slice(0, markerIdx)
    tail = rest.slice(markerIdx + 3)
  } else if (rest.endsWith('/~')) {
    head = rest.slice(0, -2)
    tail = ''
  } else {
    return null
  }

  const headParts = head.split('/').filter(Boolean)
  if (headParts.length === 0) return null

  const decodeStrict = (segment: string): string | null => {
    try {
      const value = decodeURIComponent(segment)
      if (!value || value === '.' || value === '..' || value.includes('/') || value.includes('\\') || value.includes('\0')) {
        return null
      }
      return value
    } catch {
      return null
    }
  }

  const mountId = decodeStrict(headParts[0]!)
  if (!mountId) return null

  const rootSegments: string[] = []
  for (const part of headParts.slice(1)) {
    const decoded = decodeStrict(part)
    if (!decoded) return null
    rootSegments.push(decoded)
  }
  const rootPath = rootSegments.length ? `/${rootSegments.join('/')}` : '/'

  const rawPage = tail ? `/${tail}` : '/'
  const resolved = resolveWithinRoot(rootPath, rawPage, '/')
  if (!resolved) return null

  return {
    rootRef: { mountId, path: rootPath },
    pagePath: resolved.relativePath,
    query,
    hash
  }
}

/** 検索クエリを検索エンジン URL へ変換する。 */
export function buildSearchUrl(query: string, engine: SearchEngineId, customTemplate?: string): string {
  const encoded = encodeURIComponent(query.trim())
  if (engine === 'custom' && customTemplate?.trim()) {
    const template = customTemplate.trim()
    if (/^https?:\/\//i.test(template)) {
      return template.includes('{query}') ? template.replaceAll('{query}', encoded) : `${template}${encoded}`
    }
  }
  const selected = engine === 'custom' ? SEARCH_ENGINES.duckduckgo : (SEARCH_ENGINES[engine] ?? SEARCH_ENGINES.duckduckgo)
  return selected.template.replaceAll('{query}', encoded)
}

export type ClassifiedAddress
  = | { kind: 'home' }
    | { kind: 'local', rootRef: FileRef, pagePath: string, query: string, hash: string, virtualUrl: string }
    | { kind: 'web', url: string }
    | { kind: 'search', query: string, url: string }
    | { kind: 'intent', url: string }
    | { kind: 'blocked-host-origin', url: string }
    | { kind: 'invalid', reason: string }

/** 統合アドレスバーの入力文字列を URL・検索・ローカル仮想アドレス・相対パス・カスタム Intent へ判別する。 */
export function classifyAddressInput(
  raw: string,
  options: {
    currentLocalRoot?: FileRef
    currentLocalPage?: string
    searchEngine: SearchEngineId
    customSearchUrl?: string
    hostOrigin?: string
  }
): ClassifiedAddress {
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'txun://home' || trimmed === 'about:home') {
    return { kind: 'home' }
  }

  // 1. 仮想ローカル URL
  if (trimmed.toLowerCase().startsWith(VIRTUAL_LOCAL_PREFIX)) {
    const parsed = parseVirtualLocalUrl(trimmed)
    if (!parsed) return { kind: 'invalid', reason: 'invalid-local-url' }
    return {
      kind: 'local',
      ...parsed,
      virtualUrl: formatVirtualLocalUrl(parsed.rootRef, parsed.pagePath, parsed.query, parsed.hash)
    }
  }

  // 2. その他 txun:// スキーム（txun://docs/ 等の既存 URL Intent）
  if (/^txun:\/\//i.test(trimmed)) {
    return { kind: 'intent', url: trimmed }
  }

  // 3. ローカルサイト表示中の相対・ルート相対・クエリ・ハッシュ指定
  if (
    options.currentLocalRoot
    && (trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('../') || trimmed.startsWith('?') || trimmed.startsWith('#'))
  ) {
    const basePage = options.currentLocalPage || '/index.html'
    let targetPath = basePage
    let query = ''
    let hash = ''
    let body = trimmed
    const hashIdx = body.indexOf('#')
    if (hashIdx !== -1) {
      hash = body.slice(hashIdx)
      body = body.slice(0, hashIdx)
    }
    const queryIdx = body.indexOf('?')
    if (queryIdx !== -1) {
      query = body.slice(queryIdx)
      body = body.slice(0, queryIdx)
    }
    if (body) {
      const resolved = resolveWithinRoot(options.currentLocalRoot.path, body, basePage)
      if (!resolved) return { kind: 'invalid', reason: 'outside-root' }
      targetPath = resolved.relativePath
    }
    return {
      kind: 'local',
      rootRef: options.currentLocalRoot,
      pagePath: targetPath,
      query,
      hash,
      virtualUrl: formatVirtualLocalUrl(options.currentLocalRoot, targetPath, query, hash)
    }
  }

  // 4. 明示的な http(s):// URL（危険スキーム javascript:/data:/file:/blob: は拒否）
  const schemeMatch = /^([a-z][a-z\d+.-]*):/i.exec(trimmed)
  if (schemeMatch) {
    const scheme = schemeMatch[1]!.toLowerCase()
    if (scheme !== 'http' && scheme !== 'https') {
      return { kind: 'invalid', reason: 'unsupported-scheme' }
    }
    try {
      const url = new URL(trimmed)
      if (isSameAsHostOrigin(url.href, options.hostOrigin)) {
        return { kind: 'blocked-host-origin', url: url.href }
      }
      return { kind: 'web', url: url.href }
    } catch {
      return { kind: 'invalid', reason: 'invalid-url' }
    }
  }

  // 5. ドメイン形式（空白を含まず、localhost / IP / ドット付きホスト名）
  if (!/\s/.test(trimmed) && (/^(localhost|(?:\d{1,3}\.){3}\d{1,3})(?::\d+)?(?:[/?#].*)?$/i.test(trimmed) || /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#].*)?$/i.test(trimmed))) {
    const protocol = /^(localhost|127\.|10\.|192\.168\.)/i.test(trimmed) ? 'http://' : 'https://'
    try {
      const url = new URL(protocol + trimmed)
      if (isSameAsHostOrigin(url.href, options.hostOrigin)) {
        return { kind: 'blocked-host-origin', url: url.href }
      }
      return { kind: 'web', url: url.href }
    } catch {
      // 検索キーワードへフォールバック
    }
  }

  // 6. 検索キーワード
  const searchUrl = buildSearchUrl(trimmed, options.searchEngine, options.customSearchUrl)
  if (isSameAsHostOrigin(searchUrl, options.hostOrigin)) {
    return { kind: 'blocked-host-origin', url: searchUrl }
  }
  return { kind: 'search', query: trimmed, url: searchUrl }
}

/** サイト識別子を画面表示用の簡潔なラベルへ整形する。 */
export function formatSiteLabel(siteId: SiteId, mountName?: string): string {
  const parsed = parseSiteId(siteId)
  if (!parsed) return siteId
  if (parsed.kind === 'external') return parsed.origin
  const drive = mountName || parsed.mountId
  return `${drive}:${parsed.rootPath}`
}

/** `siteId` から安全な単一ファイルストレージ ID を生成する（同期 FNV-1a 64bit 複合ハッシュ）。 */
export function siteStorageKey(siteId: SiteId): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < siteId.length; i++) {
    const code = siteId.charCodeAt(i)
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ (code + i), 0x85ebca6b) >>> 0
  }
  return `browser-site:${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`
}

/** サイト種別ごとの既定スコープ文字列を返す。 */
export function defaultScopeForSite(kind: SiteKind, startUrl: string): string {
  if (kind === 'local') return '/'
  try {
    const url = new URL(startUrl)
    return `${url.origin}/`
  } catch {
    return startUrl
  }
}

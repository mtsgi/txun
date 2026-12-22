import type { SiteKind } from '../types/site'
import { normalizeHttpOrigin } from './address'
import { resolveWithinRoot } from './path-security'

const SAFE_HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const SAFE_DATA_IMAGE = /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,[a-z0-9+/=\s]+$/i
const MAX_ICON_DATA_URL_LENGTH = 256 * 1024

/** Web App Manifest または HTML から抽出した安全なメタデータ（権限は一切含めない）。 */
export interface ExtractedWebAppMetadata {
  name?: string
  description?: string
  themeColor?: string
  startUrl?: string
  scope?: string
  iconHref?: string
  manifestHref?: string
}

/** 検証済み `#rgb` / `#rrggbb` カラーのみを許可する。 */
export function validateThemeColor(color?: string | null): string | undefined {
  if (!color) return undefined
  const trimmed = color.trim()
  return SAFE_HEX_COLOR.test(trimmed) ? trimmed : undefined
}

/** 安全な画像 Data URL（上限 256 KiB）のみを許可する。 */
export function validateIconDataUrl(url?: string | null): string | undefined {
  if (!url) return undefined
  const trimmed = url.trim()
  if (trimmed.length > MAX_ICON_DATA_URL_LENGTH) return undefined
  return SAFE_DATA_IMAGE.test(trimmed) ? trimmed : undefined
}

/**
 * HTML 文字列からタイトル・説明・テーマカラー・マニフェスト・アイコンのリンクを抽出する。
 * `DOMParser` を用いてスクリプトを実行せずに解析する。
 */
export function extractHtmlMetadata(html: string): ExtractedWebAppMetadata {
  const result: ExtractedWebAppMetadata = {}
  if (!html.trim()) return result
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const title = doc.querySelector('title')?.textContent?.trim()
    if (title) result.name = title
    const desc = doc.querySelector('meta[name="description"]')?.getAttribute('content')?.trim()
    if (desc) result.description = desc
    const theme = validateThemeColor(doc.querySelector('meta[name="theme-color"]')?.getAttribute('content'))
    if (theme) result.themeColor = theme
    const manifest = doc.querySelector('link[rel="manifest"]')?.getAttribute('href')?.trim()
    if (manifest) result.manifestHref = manifest
    const icon = doc.querySelector('link[rel~="icon"], link[rel="apple-touch-icon"]')?.getAttribute('href')?.trim()
    if (icon) result.iconHref = icon
    return result
  }
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  if (titleMatch?.[1]?.trim()) result.name = titleMatch[1].trim()
  return result
}

/**
 * Web App Manifest JSON を安全に解析する。
 * `start_url` と `scope` はルート／オリジン境界を検証し、権限関連フィールドは完全に無視する。
 */
export function parseWebAppManifest(
  jsonText: string,
  context: {
    kind: SiteKind
    manifestPathOrUrl: string
    fallbackStartUrl: string
    rootPath?: string
  }
): ExtractedWebAppMetadata {
  const parsed = JSON.parse(jsonText) as Record<string, unknown>
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid manifest JSON')
  }

  const out: ExtractedWebAppMetadata = {}
  const shortName = typeof parsed.short_name === 'string' ? parsed.short_name.trim() : ''
  const fullName = typeof parsed.name === 'string' ? parsed.name.trim() : ''
  if (shortName || fullName) out.name = shortName || fullName
  if (typeof parsed.description === 'string' && parsed.description.trim()) {
    out.description = parsed.description.trim()
  }
  if (typeof parsed.theme_color === 'string') {
    out.themeColor = validateThemeColor(parsed.theme_color)
  }

  if (Array.isArray(parsed.icons)) {
    const candidate = parsed.icons.find(
      (item): item is { src: string } => Boolean(item && typeof item === 'object' && typeof (item as { src?: unknown }).src === 'string')
    )
    if (candidate?.src.trim()) out.iconHref = candidate.src.trim()
  }

  if (context.kind === 'local') {
    const rootPath = context.rootPath ?? '/'
    if (typeof parsed.start_url === 'string' && parsed.start_url.trim()) {
      const resolved = resolveWithinRoot(rootPath, parsed.start_url.trim(), context.manifestPathOrUrl)
      if (resolved) out.startUrl = resolved.relativePath
    }
    if (typeof parsed.scope === 'string' && parsed.scope.trim()) {
      const resolved = resolveWithinRoot(rootPath, parsed.scope.trim(), context.manifestPathOrUrl)
      if (resolved) out.scope = ensureTrailingScopeSlash(resolved.relativePath)
    }
  } else {
    const baseOrigin = normalizeHttpOrigin(context.fallbackStartUrl)
    if (baseOrigin) {
      if (typeof parsed.start_url === 'string' && parsed.start_url.trim()) {
        try {
          const url = new URL(parsed.start_url.trim(), context.manifestPathOrUrl)
          if (url.origin === baseOrigin) out.startUrl = url.href
        } catch {
          // 無効な start_url は無視してフォールバックを使用
        }
      }
      if (typeof parsed.scope === 'string' && parsed.scope.trim()) {
        try {
          const url = new URL(parsed.scope.trim(), context.manifestPathOrUrl)
          if (url.origin === baseOrigin) out.scope = `${url.origin}${ensureTrailingScopeSlash(url.pathname)}`
        } catch {
          // 無効な scope は無視
        }
      }
    }
  }

  // scope が start_url を包含しない場合は安全側へ補正する。
  const effectiveStart = out.startUrl ?? context.fallbackStartUrl
  if (out.scope && !isWithinWebAppScope(context.kind, out.scope, effectiveStart)) {
    out.scope = normalizeWebAppScope(context.kind, '', effectiveStart)
  }

  return out
}

function ensureTrailingScopeSlash(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return normalized.endsWith('/') ? normalized : `${normalized}/`
}

/** `start_url` に対して整合する有効な `scope` を正規化する。 */
export function normalizeWebAppScope(kind: SiteKind, scopeInput: string, startUrl: string): string {
  const trimmed = scopeInput.trim()
  if (kind === 'local') {
    const candidate = trimmed ? ensureTrailingScopeSlash(trimmed) : '/'
    return isWithinWebAppScope('local', candidate, startUrl) ? candidate : '/'
  }
  try {
    const start = new URL(startUrl)
    if (trimmed) {
      const resolved = new URL(trimmed, start.href)
      if (resolved.origin === start.origin) {
        const candidate = `${resolved.origin}${ensureTrailingScopeSlash(resolved.pathname)}`
        if (isWithinWebAppScope('external', candidate, start.href)) return candidate
      }
    }
    return `${start.origin}/`
  } catch {
    return startUrl
  }
}

/** 遷移先 URL／パスが Web アプリの `scope` 範囲内にあるかを厳格に判定する。 */
export function isWithinWebAppScope(kind: SiteKind, scope: string, target: string): boolean {
  if (kind === 'local') {
    const normalizedScope = ensureTrailingScopeSlash(scope || '/')
    const cleanTarget = (target.split('#', 1)[0]?.split('?', 1)[0] ?? '/')
    const normalizedTarget = cleanTarget.startsWith('/') ? cleanTarget : `/${cleanTarget}`
    if (normalizedScope === '/') return normalizedTarget.startsWith('/')
    const withoutSlash = normalizedScope.slice(0, -1)
    return normalizedTarget === withoutSlash || normalizedTarget.startsWith(normalizedScope)
  }
  try {
    const scopeUrl = new URL(scope)
    const targetUrl = new URL(target)
    if (scopeUrl.origin !== targetUrl.origin) return false
    const scopePath = ensureTrailingScopeSlash(scopeUrl.pathname)
    if (scopePath === '/') return true
    const withoutSlash = scopePath.slice(0, -1)
    return targetUrl.pathname === withoutSlash || targetUrl.pathname.startsWith(scopePath)
  } catch {
    return false
  }
}

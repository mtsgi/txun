import { normalizeFsPath, splitFsPath } from '#layers/txunos-core/app/utils/filesystem-path'

/**
 * 仮想パス文字列の安全性を検証してデコードする。
 * NUL バイト、バックスラッシュ、不正なパーセントエンコード、デコード前後で現れる `..` による境界逸脱を拒否する。
 */
export function decodeVirtualPathSafely(raw: string): string | null {
  if (typeof raw !== 'string') return null
  if (raw.includes('\0') || raw.includes('\\')) return null

  // 多重パーセントエンコード（例: %252e%252e, %252f, %255c）も最大 3 段確認して拒否する。
  let current = raw
  for (let pass = 0; pass < 3; pass++) {
    if (/%(?:00|5c)/i.test(current)) return null
    let decoded: string
    try {
      decoded = decodeURIComponent(current)
    } catch {
      return null
    }
    if (decoded.includes('\0') || decoded.includes('\\')) return null
    if (decoded === current) break
    // エンコードされたパス区切り（%2f）や親参照（%2e%2e）が隠されていた場合は何段目でも拒否。
    if (/%(?:2f|2e)/i.test(current)) {
      const checkParts = decoded.split('/')
      if (checkParts.some(part => part === '..' || part === '.')) return null
      if (/%2f/i.test(current)) return null
    }
    current = decoded
  }

  return current
}

/**
 * サイトルート基準で相対／ルート相対パスを解決し、ルート境界外への脱出を厳格に拒否する。
 * `..` がルートより上へ遡る場合は `null` を返す。
 */
export function resolveWithinRoot(
  rootPath: string,
  rawRequestPath: string,
  basePagePath = '/index.html'
): { relativePath: string, absolutePath: string } | null {
  const normalizedRoot = normalizeFsPath(rootPath)
  const stripped = rawRequestPath.split('#', 1)[0]?.split('?', 1)[0] ?? ''
  const decoded = decodeVirtualPathSafely(stripped)
  if (decoded === null) return null

  const rawBase = basePagePath.startsWith('/') ? basePagePath : `/${basePagePath}`
  const baseSegments = splitFsPath(rawBase)
  if (!rawBase.endsWith('/') && baseSegments.length > 0) {
    baseSegments.pop()
  }

  const stack = decoded.startsWith('/') ? [] : [...baseSegments]
  const parts = decoded.split('/')
  for (const part of parts) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (stack.length === 0) return null
      stack.pop()
      continue
    }
    if (part.includes('\0') || part.includes('\\')) return null
    stack.push(part)
  }

  const relativePath = stack.length > 0 ? `/${stack.join('/')}` : '/'
  const trailingSlash = decoded.endsWith('/') && relativePath !== '/' ? '/' : ''
  const rootSegments = splitFsPath(normalizedRoot)
  const absolutePath = rootSegments.length + stack.length > 0
    ? `/${[...rootSegments, ...stack].join('/')}`
    : '/'

  if (!isPathWithinRoot(normalizedRoot, absolutePath)) return null
  return {
    relativePath: relativePath + trailingSlash,
    absolutePath
  }
}

/** 絶対パス `candidatePath` が `rootPath` の配下（同一含む）にあるかを判定する。 */
export function isPathWithinRoot(rootPath: string, candidatePath: string): boolean {
  const root = normalizeFsPath(rootPath)
  const candidate = normalizeFsPath(candidatePath)
  if (root === '/') return candidate.startsWith('/')
  return candidate === root || candidate.startsWith(`${root}/`)
}

/**
 * 仮想ローカル URL のパスセグメントを安全かつ可逆的にエンコードする。
 * `escapeTilde` を有効にすると予約区切り文字 `~` を `%7E` としてエンコードする。
 */
export function encodeVirtualSegment(segment: string, escapeTilde = false): string {
  const encoded = encodeURIComponent(segment)
  return escapeTilde ? encoded.replace(/~/g, '%7E') : encoded
}

/** ダウンロードファイル名からディレクトリ階層と危険文字を除去して安全な単一ファイル名へ正規化する。 */
export function sanitizeDownloadFilename(name: string, fallback = 'download'): string {
  const segments = name.split(/[/\\]+/).filter(Boolean)
  const base = segments[segments.length - 1] ?? ''
  const cleaned = base
    .replace(/[\0:*?"<>|]/g, '_')
    .replace(/^\.+/, '')
    .trim()
  return cleaned || fallback
}

/** 同名ファイル衝突時に既存ファイルを保護するための連番付きファイル名を生成する。 */
export function numberedDownloadFilename(filename: string, index: number): string {
  if (index <= 0) return filename
  const dot = filename.lastIndexOf('.')
  if (dot > 0 && dot < filename.length - 1) {
    return `${filename.slice(0, dot)} (${index})${filename.slice(dot)}`
  }
  return `${filename} (${index})`
}

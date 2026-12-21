const MIME_BY_EXT: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  cjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json; charset=utf-8',
  map: 'application/json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  bmp: 'image/bmp',
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  otf: 'font/otf',
  eot: 'application/vnd.ms-fontobject',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
  wasm: 'application/wasm',
  xml: 'application/xml; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  pdf: 'application/pdf'
}

/** 欠落時に SPA HTML フォールバックへ誤変換してはならない既知の静的資産拡張子。 */
const NON_HTML_ASSET_EXTENSIONS = new Set([
  'css', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'json', 'webmanifest', 'map',
  'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'ico', 'bmp', 'tiff', 'tif',
  'woff2', 'woff', 'ttf', 'otf', 'eot',
  'mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac',
  'mp4', 'webm', 'ogv', 'mov', 'mkv',
  'wasm', 'xml', 'txt', 'md', 'csv', 'pdf', 'zip', 'gz', 'tar'
])

/** パス末尾の拡張子（小文字、ドットなし）を返す。 */
export function pathExtension(path: string): string {
  const clean = path.split('#', 1)[0]?.split('?', 1)[0] ?? ''
  const slash = clean.lastIndexOf('/')
  const name = slash === -1 ? clean : clean.slice(slash + 1)
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return ''
  return name.slice(dot + 1).toLowerCase()
}

/** 拡張子から仮想 HTTP 配信用の MIME タイプを返す。 */
export function mimeTypeForPath(path: string, fallback = 'application/octet-stream'): string {
  const ext = pathExtension(path)
  return (ext && MIME_BY_EXT[ext]) || fallback
}

/** テキストベースの MIME かどうかを判定する。 */
export function isTextMime(mime: string): boolean {
  const lower = mime.toLowerCase()
  return lower.startsWith('text/')
    || lower.includes('javascript')
    || lower.includes('json')
    || lower.includes('xml')
    || lower.includes('svg')
}

/** SPA フォールバックの対象外とすべき静的資産パスかどうかを判定する。 */
export function isExplicitAssetPath(path: string): boolean {
  const ext = pathExtension(path)
  return Boolean(ext && NON_HTML_ASSET_EXTENSIONS.has(ext))
}

/** HTML ドキュメントパスかどうかを判定する。 */
export function isHtmlPath(path: string): boolean {
  const ext = pathExtension(path)
  return ext === 'html' || ext === 'htm'
}

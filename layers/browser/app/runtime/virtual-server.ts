import { normalizeFsPath } from '#layers/txunos-core/app/utils/filesystem-path'
import type { FileRef, FileSystemEntry } from '#layers/txunos-core/app/utils/filesystem-types'
import { mapFileSystemError } from '#layers/txunos-core/app/utils/filesystem-types'
import type { VirtualHttpRequest, VirtualHttpResponse, VirtualSessionConfig } from '../types/runtime'
import type { SitePermissions } from '../types/site'
import { isExplicitAssetPath, isHtmlPath, mimeTypeForPath } from '../utils/mime'
import { resolveWithinRoot } from '../utils/path-security'
import { rewriteCssAsync, rewriteEsModule, transformHtmlDocument, TXUN_LOCAL_MODULE_PREFIX } from './module-rewriter'
import type { HtmlScriptDescriptor } from './module-rewriter'

/** 仮想 HTTP エンジンが利用する最小ファイル読み取りインターフェース。 */
export interface VirtualFileReader {
  stat: (ref: FileRef) => Promise<FileSystemEntry>
  readFileBlob: (ref: FileRef) => Promise<Blob>
}

export const MAX_VIRTUAL_ASSET_BYTES = 32 * 1024 * 1024
export const MAX_VIRTUAL_TEXT_BYTES = 8 * 1024 * 1024
export const MAX_STATIC_DATA_URL_BYTES = 2 * 1024 * 1024
export const MAX_CONCURRENT_FILE_READS = 6
export const MAX_MODULE_GRAPH_FILES = 300

export interface ActiveVirtualSession extends VirtualSessionConfig {
  active: boolean
  createdAt: number
}

export interface BuiltPageAsset {
  path: string
  mime: string
  bytes: Uint8Array
}

export interface BuiltPagePayload {
  status: number
  is404: boolean
  isFallbackHtml: boolean
  resolvedPath: string
  title: string
  headHtml: string
  bodyHtml: string
  htmlAttributes: Record<string, string>
  bodyAttributes: Record<string, string>
  /** スタイルシート（ローカル展開済み CSS と外部 link URL）。 */
  stylesheets: Array<{ inline: boolean, css?: string, externalHref?: string, media?: string }>
  /** スクリプト実行順リスト（JS 有効時のみ）。 */
  scripts: Array<{
    kind: 'classic' | 'module'
    inline: boolean
    moduleKey?: string
    code?: string
    externalSrc?: string
  }>
  /** Import Map 用モジュールマップ (`@txun-local/path` -> 書き換え済み JS ソース)。 */
  modules: Record<string, string>
  /** 初回 HTML・CSS が参照しているローカルバイナリ資産一覧。 */
  assets: BuiltPageAsset[]
  /** 静的モード（JS 無効時）で埋め込んだ資産の data URL マップ。 */
  staticDataUrls: Record<string, string>
  /** ページ構築中に発生した非致命エラーや 404 情報（DevTools Network へ記録）。 */
  diagnostics: Array<{ url: string, status: number, resourceType: string, error?: string }>
}

const textDecoder = new TextDecoder('utf-8')
const textEncoder = new TextEncoder()

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

/** 並列数を上限内に制限して配列タスクを実行する。 */
async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let nextIndex = 0
  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const idx = nextIndex++
      results[idx] = await worker(items[idx]!)
    }
  }
  const count = Math.min(limit, items.length)
  await Promise.all(Array.from({ length: count }, () => runWorker()))
  return results
}

function makeErrorResponse(
  status: number,
  statusText: string,
  errorCode: NonNullable<VirtualHttpResponse['errorCode']>,
  message: string
): VirtualHttpResponse {
  return {
    status,
    statusText,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store'
    },
    body: textEncoder.encode(message),
    mime: 'text/plain; charset=utf-8',
    errorCode
  }
}

/**
 * 認証付きセッション・ルート境界・MIME・404・静的／SPA 切替を統括する仮想 HTTP エンジン。
 * OPFS 内蔵ドライブと外部マウントの双方を `VirtualFileReader` 経由で透過的に扱う。
 */
export class VirtualSiteServer {
  private readonly sessions = new Map<string, ActiveVirtualSession>()

  constructor(private readonly reader: VirtualFileReader) {}

  createSession(config: Omit<VirtualSessionConfig, 'sessionId'> & { sessionId?: string }): ActiveVirtualSession {
    const sessionId = config.sessionId ?? `vs-${crypto.randomUUID()}`
    const session: ActiveVirtualSession = {
      ...config,
      sessionId,
      rootRef: { mountId: config.rootRef.mountId, path: normalizeFsPath(config.rootRef.path) },
      entryPage: config.entryPage.startsWith('/') ? config.entryPage : `/${config.entryPage}`,
      active: true,
      createdAt: Date.now()
    }
    this.sessions.set(sessionId, session)
    return session
  }

  getSession(sessionId: string): ActiveVirtualSession | undefined {
    return this.sessions.get(sessionId)
  }

  isSessionValid(sessionId: string, expectedGeneration: number): boolean {
    const session = this.sessions.get(sessionId)
    return Boolean(session && session.active && session.permissionGeneration === expectedGeneration)
  }

  updateSessionGeneration(siteId: string, newGeneration: number): void {
    for (const session of this.sessions.values()) {
      if (session.siteId === siteId) {
        session.permissionGeneration = newGeneration
      }
    }
  }

  revokeSession(sessionId: string): void {
    const session = this.sessions.get(sessionId)
    if (session) session.active = false
    this.sessions.delete(sessionId)
  }

  revokeSiteSessions(siteId: string): void {
    for (const [id, session] of this.sessions.entries()) {
      if (session.siteId === siteId) {
        session.active = false
        this.sessions.delete(id)
      }
    }
  }

  activeSessionCount(): number {
    return this.sessions.size
  }

  private async tryReadFile(
    mountId: string,
    absolutePath: string,
    maxBytes: number
  ): Promise<{ bytes: Uint8Array, mime: string, resolvedAbs: string } | { error: 'NOT_FOUND' | 'PERMISSION_DENIED' | 'UNAVAILABLE' | 'TOO_LARGE' }> {
    try {
      const ref: FileRef = { mountId, path: absolutePath }
      const entry = await this.reader.stat(ref)
      if (entry.kind !== 'file') return { error: 'NOT_FOUND' }
      if (typeof entry.size === 'number' && entry.size > maxBytes) return { error: 'TOO_LARGE' }
      const blob = await this.reader.readFileBlob(ref)
      if (blob.size > maxBytes) return { error: 'TOO_LARGE' }
      const buffer = await blob.arrayBuffer()
      return {
        bytes: new Uint8Array(buffer),
        mime: mimeTypeForPath(absolutePath, blob.type || 'application/octet-stream'),
        resolvedAbs: absolutePath
      }
    } catch (error) {
      const mapped = mapFileSystemError(error, absolutePath)
      if (mapped.code === 'NOT_FOUND' || mapped.code === 'TYPE_CONFLICT' || mapped.code === 'NOT_FILE') {
        return { error: 'NOT_FOUND' }
      }
      if (mapped.code === 'PERMISSION_DENIED') return { error: 'PERMISSION_DENIED' }
      return { error: 'UNAVAILABLE' }
    }
  }

  private async resolveTargetFile(
    session: ActiveVirtualSession,
    relativePath: string,
    absolutePath: string,
    isNavigation: boolean
  ): Promise<{ bytes: Uint8Array, mime: string, resolvedPath: string, isFallbackHtml: boolean } | { error: VirtualHttpResponse }> {
    const maxBytes = isHtmlPath(relativePath) ? MAX_VIRTUAL_TEXT_BYTES : MAX_VIRTUAL_ASSET_BYTES
    const mountId = session.rootRef.mountId

    // 1. 直接ファイルが存在するか確認（末尾 / のディレクトリ指定はスキップ）
    if (!relativePath.endsWith('/')) {
      const direct = await this.tryReadFile(mountId, absolutePath, maxBytes)
      if ('bytes' in direct) {
        return { bytes: direct.bytes, mime: direct.mime, resolvedPath: relativePath, isFallbackHtml: false }
      }
      if (direct.error === 'PERMISSION_DENIED') {
        return { error: makeErrorResponse(403, 'Forbidden', 'PERMISSION_DENIED', 'Mount permission denied.') }
      }
      if (direct.error === 'TOO_LARGE') {
        return { error: makeErrorResponse(413, 'Payload Too Large', 'TOO_LARGE', 'Asset exceeds safety size limit.') }
      }
    }

    // 2. ディレクトリの場合は index.html / index.htm を解決
    const cleanRel = relativePath === '/' ? '' : relativePath.replace(/\/$/, '')
    const baseAbs = normalizeFsPath(absolutePath)
    for (const indexFile of ['index.html', 'index.htm']) {
      const idxRel = `${cleanRel}/${indexFile}`
      const idxAbs = baseAbs === '/' ? `/${indexFile}` : `${baseAbs}/${indexFile}`
      const candidate = await this.tryReadFile(mountId, idxAbs, MAX_VIRTUAL_TEXT_BYTES)
      if ('bytes' in candidate) {
        return { bytes: candidate.bytes, mime: candidate.mime, resolvedPath: idxRel, isFallbackHtml: false }
      }
      if (candidate.error === 'PERMISSION_DENIED') {
        return { error: makeErrorResponse(403, 'Forbidden', 'PERMISSION_DENIED', 'Mount permission denied.') }
      }
    }

    // 3. SPA モード: HTML ページ遷移に限定してサイトのエントリー HTML へフォールバック（静的資産の欠落は絶対に 404！）
    if (session.mode === 'spa' && isNavigation && !isExplicitAssetPath(relativePath)) {
      const entryResolved = resolveWithinRoot(session.rootRef.path, session.entryPage, '/')
      if (entryResolved) {
        if (!entryResolved.relativePath.endsWith('/')) {
          const fallback = await this.tryReadFile(mountId, entryResolved.absolutePath, MAX_VIRTUAL_TEXT_BYTES)
          if ('bytes' in fallback) {
            return {
              bytes: fallback.bytes,
              mime: fallback.mime,
              resolvedPath: entryResolved.relativePath,
              isFallbackHtml: true
            }
          }
          if (fallback.error === 'PERMISSION_DENIED') {
            return { error: makeErrorResponse(403, 'Forbidden', 'PERMISSION_DENIED', 'Mount permission denied.') }
          }
        }
        const entryClean = entryResolved.relativePath === '/' ? '' : entryResolved.relativePath.replace(/\/$/, '')
        const entryAbsBase = normalizeFsPath(entryResolved.absolutePath)
        for (const indexFile of ['index.html', 'index.htm']) {
          const idxRel = `${entryClean}/${indexFile}`
          const idxAbs = entryAbsBase === '/' ? `/${indexFile}` : `${entryAbsBase}/${indexFile}`
          const candidate = await this.tryReadFile(mountId, idxAbs, MAX_VIRTUAL_TEXT_BYTES)
          if ('bytes' in candidate) {
            return {
              bytes: candidate.bytes,
              mime: candidate.mime,
              resolvedPath: idxRel,
              isFallbackHtml: true
            }
          }
          if (candidate.error === 'PERMISSION_DENIED') {
            return { error: makeErrorResponse(403, 'Forbidden', 'PERMISSION_DENIED', 'Mount permission denied.') }
          }
        }
      }
    }

    return { error: makeErrorResponse(404, 'Not Found', 'NOT_FOUND', `Not Found: ${relativePath}`) }
  }

  /**
   * 仮想 HTTP リクエストを検証・解決してレスポンスを返す。
   * 要求受付時とファイル読み込み後の双方でセッション・権限世代を再検証する。
   */
  async handleRequest(req: VirtualHttpRequest, expectedGeneration: number): Promise<VirtualHttpResponse> {
    if (!this.isSessionValid(req.sessionId, expectedGeneration)) {
      return makeErrorResponse(403, 'Forbidden', 'SESSION_INVALID', 'Virtual delivery session is invalid or expired.')
    }
    const session = this.sessions.get(req.sessionId)!
    const method = req.method.toUpperCase()
    if (method !== 'GET' && method !== 'HEAD') {
      return makeErrorResponse(405, 'Method Not Allowed', 'FORBIDDEN', `Method ${method} is not supported on local static sites.`)
    }

    const resolved = resolveWithinRoot(session.rootRef.path, req.rawPath, req.basePath ?? '/')
    if (!resolved) {
      return makeErrorResponse(403, 'Forbidden', 'FORBIDDEN', 'Path traversal or out-of-root access blocked.')
    }

    const outcome = await this.resolveTargetFile(
      session,
      resolved.relativePath,
      resolved.absolutePath,
      Boolean(req.isNavigation)
    )

    // 非同期読み取り後にセッションと世代を再検証（権限変更・削除・終了後の遅延返却を防止）
    if (!this.isSessionValid(req.sessionId, expectedGeneration)) {
      return makeErrorResponse(403, 'Forbidden', 'SESSION_INVALID', 'Virtual delivery session expired during request.')
    }

    if ('error' in outcome) return outcome.error

    return {
      status: 200,
      statusText: 'OK',
      headers: {
        'Content-Type': outcome.mime,
        'Cache-Control': 'no-store',
        'X-Txun-Resolved-Path': outcome.resolvedPath
      },
      body: method === 'HEAD' ? new Uint8Array(0) : outcome.bytes,
      resolvedPath: outcome.resolvedPath,
      mime: outcome.mime,
      isFallbackHtml: outcome.isFallbackHtml
    }
  }

  /**
   * 動的 `import()` 用に、指定モジュールとその静的依存サブグラフを収集・書き換えして返す。
   */
  async resolveModuleGraph(
    sessionId: string,
    expectedGeneration: number,
    entryPaths: readonly string[],
    alreadyLoaded: ReadonlySet<string> = new Set()
  ): Promise<{ modules: Record<string, string>, missing: Array<{ path: string, status: number }> }> {
    const session = this.sessions.get(sessionId)
    if (!session || !this.isSessionValid(sessionId, expectedGeneration)) {
      throw new DOMException('Virtual session expired', 'SecurityError')
    }

    const modules: Record<string, string> = {}
    const missing: Array<{ path: string, status: number }> = []
    const seen = new Set<string>(alreadyLoaded)
    const queue: string[] = []
    for (const p of entryPaths) {
      if (!seen.has(p)) {
        seen.add(p)
        queue.push(p)
      }
    }

    while (queue.length > 0 && seen.size <= MAX_MODULE_GRAPH_FILES) {
      const batch = queue.splice(0, MAX_CONCURRENT_FILE_READS)
      const batchResults = await mapWithConcurrency(batch, MAX_CONCURRENT_FILE_READS, async (modPath) => {
        const res = await this.handleRequest({
          sessionId,
          method: 'GET',
          rawPath: modPath,
          basePath: '/',
          isNavigation: false
        }, expectedGeneration)
        if (res.status !== 200) {
          missing.push({ path: modPath, status: res.status })
          return []
        }
        const source = textDecoder.decode(res.body)
        const rewritten = rewriteEsModule(source, modPath, session.rootRef.path)
        modules[`${TXUN_LOCAL_MODULE_PREFIX}${modPath}`] = rewritten.code
        return rewritten.dependencies
      })

      if (!this.isSessionValid(sessionId, expectedGeneration)) {
        throw new DOMException('Virtual session expired', 'SecurityError')
      }

      for (const deps of batchResults) {
        for (const dep of deps) {
          if (!seen.has(dep) && seen.size < MAX_MODULE_GRAPH_FILES) {
            seen.add(dep)
            queue.push(dep)
          }
        }
      }
    }

    return { modules, missing }
  }

  /**
   * 指定ローカルページの描画に必要な HTML・CSS・スクリプト・モジュールグラフ・参照資産のみを
   * オンデマンド構築する（プロジェクト内全ファイルの先行読み込みは行わない）。
   */
  async buildPagePayload(
    sessionId: string,
    expectedGeneration: number,
    pagePath: string,
    permissions: SitePermissions
  ): Promise<BuiltPagePayload> {
    const session = this.sessions.get(sessionId)
    if (!session || !this.isSessionValid(sessionId, expectedGeneration)) {
      throw new DOMException('Virtual session expired', 'SecurityError')
    }

    const pageRes = await this.handleRequest({
      sessionId,
      method: 'GET',
      rawPath: pagePath,
      basePath: '/',
      isNavigation: true
    }, expectedGeneration)

    const diagnostics: BuiltPagePayload['diagnostics'] = []

    if (pageRes.status !== 200) {
      diagnostics.push({ url: pagePath, status: pageRes.status, resourceType: 'document', error: pageRes.statusText })
      return {
        status: pageRes.status,
        is404: pageRes.status === 404,
        isFallbackHtml: false,
        resolvedPath: pagePath,
        title: `${pageRes.status} ${pageRes.statusText}`,
        headHtml: '',
        bodyHtml: `<main style="font-family:system-ui,sans-serif;padding:2rem;color:#334155"><h1>${pageRes.status} ${pageRes.statusText}</h1><p>${textDecoder.decode(pageRes.body).replaceAll('<', '&lt;')}</p></main>`,
        htmlAttributes: {},
        bodyAttributes: {},
        stylesheets: [],
        scripts: [],
        modules: {},
        assets: [],
        staticDataUrls: {},
        diagnostics
      }
    }

    const resolvedPath = pageRes.resolvedPath ?? pagePath
    const htmlText = textDecoder.decode(pageRes.body)
    const allowScripts = permissions.javascript
    const transformed = transformHtmlDocument(htmlText, resolvedPath, session.rootRef.path, {
      allowScripts,
      allowedOrigins: permissions.allowedOrigins
    })
    for (const blocked of transformed.blockedExternalUrls) {
      diagnostics.push({
        url: blocked.url,
        status: 403,
        resourceType: blocked.resourceType,
        error: 'External origin blocked by site permissions'
      })
    }

    const neededAssets = new Set<string>(transformed.localAssets)
    const stylesheets: BuiltPagePayload['stylesheets'] = []

    // ローカル CSS と @import / url(...) を PostCSS で解決
    const canFetchLocal = permissions.localFetch
    for (const sheet of transformed.stylesheets) {
      if (sheet.externalHref) {
        stylesheets.push({ inline: false, externalHref: sheet.externalHref, media: sheet.media })
        continue
      }
      let cssSource: string | null = null
      let cssBasePath = resolvedPath
      if (sheet.inline) {
        cssSource = sheet.css ?? ''
      } else if (sheet.hrefPath) {
        if (!canFetchLocal) {
          diagnostics.push({ url: sheet.hrefPath, status: 403, resourceType: 'stylesheet', error: 'Local resource fetch blocked' })
          continue
        }
        const cssRes = await this.handleRequest({
          sessionId,
          method: 'GET',
          rawPath: sheet.hrefPath,
          basePath: resolvedPath,
          isNavigation: false
        }, expectedGeneration)
        if (cssRes.status !== 200) {
          diagnostics.push({ url: sheet.hrefPath, status: cssRes.status, resourceType: 'stylesheet', error: cssRes.statusText })
          continue
        }
        cssSource = textDecoder.decode(cssRes.body)
        cssBasePath = sheet.hrefPath
      }
      if (cssSource === null) continue

      const rewrittenCss = await rewriteCssAsync(cssSource, cssBasePath, session.rootRef.path, {
        resolveImport: async (importedPath) => {
          if (!canFetchLocal) return null
          const impRes = await this.handleRequest({
            sessionId,
            method: 'GET',
            rawPath: importedPath,
            basePath: cssBasePath,
            isNavigation: false
          }, expectedGeneration)
          if (impRes.status !== 200) {
            diagnostics.push({ url: importedPath, status: impRes.status, resourceType: 'stylesheet', error: impRes.statusText })
            return null
          }
          return textDecoder.decode(impRes.body)
        },
        rewriteAssetUrl: (assetPath) => {
          neededAssets.add(assetPath)
          return `__TXUN_CSS_ASSET__${encodeURIComponent(assetPath)}__`
        }
      })
      stylesheets.push({ inline: true, css: rewrittenCss.css, media: sheet.media })
    }

    // スクリプト & ES モジュールグラフの解決（JS 有効時のみ）
    const builtScripts: BuiltPagePayload['scripts'] = []
    let modules: Record<string, string> = {}

    if (allowScripts) {
      const moduleEntryPaths: string[] = []
      const inlineModuleEntries: Array<{ key: string, code: string, deps: string[] }> = []
      let inlineModCounter = 0

      for (const script of transformed.scripts as HtmlScriptDescriptor[]) {
        if (script.externalSrc) {
          builtScripts.push({ kind: script.kind, inline: false, externalSrc: script.externalSrc })
          continue
        }
        if (script.inline) {
          const rawCode = script.code ?? ''
          if (script.kind === 'module') {
            const rewritten = rewriteEsModule(rawCode, resolvedPath, session.rootRef.path)
            const key = `${TXUN_LOCAL_MODULE_PREFIX}/__inline_${++inlineModCounter}.mjs`
            inlineModuleEntries.push({ key, code: rewritten.code, deps: rewritten.dependencies })
            moduleEntryPaths.push(...rewritten.dependencies)
            builtScripts.push({ kind: 'module', inline: false, moduleKey: key })
          } else {
            builtScripts.push({ kind: 'classic', inline: true, code: rawCode })
          }
          continue
        }
        if (script.srcPath) {
          if (!canFetchLocal) {
            diagnostics.push({ url: script.srcPath, status: 403, resourceType: 'script', error: 'Local resource fetch blocked' })
            continue
          }
          if (script.kind === 'module') {
            moduleEntryPaths.push(script.srcPath)
            builtScripts.push({ kind: 'module', inline: false, moduleKey: `${TXUN_LOCAL_MODULE_PREFIX}${script.srcPath}` })
          } else {
            const jsRes = await this.handleRequest({
              sessionId,
              method: 'GET',
              rawPath: script.srcPath,
              basePath: resolvedPath,
              isNavigation: false
            }, expectedGeneration)
            if (jsRes.status !== 200) {
              diagnostics.push({ url: script.srcPath, status: jsRes.status, resourceType: 'script', error: jsRes.statusText })
              continue
            }
            builtScripts.push({ kind: 'classic', inline: true, code: textDecoder.decode(jsRes.body) })
          }
        }
      }

      if (moduleEntryPaths.length > 0 && canFetchLocal) {
        const graph = await this.resolveModuleGraph(sessionId, expectedGeneration, moduleEntryPaths)
        modules = graph.modules
        for (const miss of graph.missing) {
          diagnostics.push({ url: miss.path, status: miss.status, resourceType: 'script', error: 'Module not found' })
        }
      }
      for (const inlineMod of inlineModuleEntries) {
        modules[inlineMod.key] = inlineMod.code
      }
    }

    // HTML / CSS から直接参照されているローカル資産のみ並列上限付きで読み込む
    const assets: BuiltPageAsset[] = []
    const staticDataUrls: Record<string, string> = {}
    const assetList = [...neededAssets]
    if (assetList.length > 0 && canFetchLocal) {
      await mapWithConcurrency(assetList, MAX_CONCURRENT_FILE_READS, async (assetPath) => {
        const res = await this.handleRequest({
          sessionId,
          method: 'GET',
          rawPath: assetPath,
          basePath: resolvedPath,
          isNavigation: false
        }, expectedGeneration)
        if (res.status !== 200) {
          diagnostics.push({ url: assetPath, status: res.status, resourceType: 'asset', error: res.statusText })
          return
        }
        if (allowScripts) {
          assets.push({ path: assetPath, mime: res.mime, bytes: res.body })
        } else if (res.body.byteLength <= MAX_STATIC_DATA_URL_BYTES) {
          staticDataUrls[assetPath] = `data:${res.mime};base64,${bytesToBase64(res.body)}`
        }
      })
    } else if (assetList.length > 0 && !canFetchLocal) {
      for (const assetPath of assetList) {
        diagnostics.push({ url: assetPath, status: 403, resourceType: 'asset', error: 'Local resource fetch blocked' })
      }
    }

    // 最終返却前の再検証
    if (!this.isSessionValid(sessionId, expectedGeneration)) {
      throw new DOMException('Virtual session expired', 'SecurityError')
    }

    return {
      status: 200,
      is404: false,
      isFallbackHtml: Boolean(pageRes.isFallbackHtml),
      resolvedPath,
      title: transformed.title,
      headHtml: transformed.headHtml,
      bodyHtml: transformed.bodyHtml,
      htmlAttributes: transformed.htmlAttributes,
      bodyAttributes: transformed.bodyAttributes,
      stylesheets,
      scripts: builtScripts,
      modules,
      assets,
      staticDataUrls,
      diagnostics
    }
  }
}

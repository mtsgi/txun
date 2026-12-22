import { parse as parseJs } from 'acorn'
import { parse as parseHtml, serialize as serializeHtml } from 'parse5'
import type { DefaultTreeAdapterTypes } from 'parse5'
import postcss from 'postcss'
import valueParser from 'postcss-value-parser'
import { normalizeHttpOrigin } from '../utils/address'
import { resolveWithinRoot } from '../utils/path-security'

export const TXUN_LOCAL_MODULE_PREFIX = '@txun-local'
export const TXUN_VIRTUAL_ORIGIN = 'https://txun.local'

interface TextPatch {
  start: number
  end: number
  replacement: string
}

interface AcornNode {
  type: string
  start: number
  end: number
  [key: string]: unknown
}

function isLocalSpecifier(specifier: string): boolean {
  const trimmed = specifier.trim()
  if (!trimmed) return false
  if (trimmed.startsWith('./') || trimmed.startsWith('../') || trimmed.startsWith('/')) return true
  return false
}

function isLocalCssUrl(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.startsWith('#')) return false
  if (/^(?:https?:|data:|blob:|mailto:|tel:|javascript:)/i.test(trimmed)) return false
  return true
}

function walkAcorn(node: unknown, visit: (node: AcornNode) => void): void {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const item of node) walkAcorn(item, visit)
    return
  }
  const typed = node as AcornNode
  if (typeof typed.type !== 'string') return
  visit(typed)
  for (const [key, value] of Object.entries(typed)) {
    if (key === 'type' || key === 'start' || key === 'end' || key === 'loc' || key === 'range') continue
    if (value && typeof value === 'object') walkAcorn(value, visit)
  }
}

function applyPatches(source: string, patches: TextPatch[]): string {
  if (!patches.length) return source
  // 重複範囲を避けつつ後ろから適用してオフセットを保つ。
  const sorted = patches.slice().sort((a, b) => b.start - a.start || b.end - a.end)
  let out = source
  let lastStart = Infinity
  for (const patch of sorted) {
    if (patch.end > lastStart) continue
    out = out.slice(0, patch.start) + patch.replacement + out.slice(patch.end)
    lastStart = patch.start
  }
  return out
}

export interface RewrittenModule {
  code: string
  dependencies: string[]
  parseError?: string
}

/**
 * Acorn AST 解析により ES Module の静的 import/export、動的 `import()`、`import.meta.url` を
 * サンドボックス内の安全な仮想参照へ書き換える。
 */
export function rewriteEsModule(code: string, currentPath: string, rootPath: string): RewrittenModule {
  const normalizedCurrent = currentPath.startsWith('/') ? currentPath : `/${currentPath}`
  let ast: AcornNode
  try {
    ast = parseJs(code, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      allowHashBang: true
    }) as unknown as AcornNode
  } catch (error) {
    return {
      code,
      dependencies: [],
      parseError: error instanceof Error ? error.message : String(error)
    }
  }

  const patches: TextPatch[] = []
  const deps = new Set<string>()
  const virtualUrl = `${TXUN_VIRTUAL_ORIGIN}${normalizedCurrent}`

  walkAcorn(ast, (node) => {
    // 1. 静的 import / export ... from '...'
    if (
      (node.type === 'ImportDeclaration' || node.type === 'ExportNamedDeclaration' || node.type === 'ExportAllDeclaration')
      && node.source
      && typeof node.source === 'object'
    ) {
      const sourceNode = node.source as AcornNode
      if (sourceNode.type === 'Literal' && typeof sourceNode.value === 'string' && isLocalSpecifier(sourceNode.value)) {
        const resolved = resolveWithinRoot(rootPath, sourceNode.value, normalizedCurrent)
        if (resolved) {
          deps.add(resolved.relativePath)
          patches.push({
            start: sourceNode.start,
            end: sourceNode.end,
            replacement: JSON.stringify(`${TXUN_LOCAL_MODULE_PREFIX}${resolved.relativePath}`)
          })
        }
      }
      return
    }

    // 2. 動的 import(expr) -> window.__txunImport(expr, currentPath)
    if (node.type === 'ImportExpression' && node.source && typeof node.source === 'object') {
      const sourceNode = node.source as AcornNode
      const exprCode = code.slice(sourceNode.start, sourceNode.end)
      patches.push({
        start: node.start,
        end: node.end,
        replacement: `window.__txunImport((${exprCode}), ${JSON.stringify(normalizedCurrent)})`
      })
      return
    }

    // 3. import.meta.url -> 'https://txun.local/<currentPath>'
    if (
      node.type === 'MemberExpression'
      && !node.computed
      && node.object
      && typeof node.object === 'object'
      && node.property
      && typeof node.property === 'object'
    ) {
      const obj = node.object as AcornNode
      const prop = node.property as AcornNode
      if (
        obj.type === 'MetaProperty'
        && (obj.meta as AcornNode | undefined)?.name === 'import'
        && (obj.property as AcornNode | undefined)?.name === 'meta'
        && prop.type === 'Identifier'
        && prop.name === 'url'
      ) {
        patches.push({
          start: node.start,
          end: node.end,
          replacement: JSON.stringify(virtualUrl)
        })
      }
    }
  })

  return {
    code: applyPatches(code, patches),
    dependencies: [...deps]
  }
}

export interface RewrittenCss {
  css: string
  assetPaths: string[]
  importPaths: string[]
}

/**
 * PostCSS と postcss-value-parser を用いて CSS の `@import` と `url(...)` を書き換える。
 * コメントやエスケープ文字列を壊さずにローカル資産パスを抽出・変換する。
 */
export async function rewriteCssAsync(
  cssText: string,
  currentPath: string,
  rootPath: string,
  options: {
    resolveImport?: (importedPath: string) => Promise<string | null>
    rewriteAssetUrl: (resolvedAssetPath: string) => Promise<string | null> | string | null
    visited?: Set<string>
    maxDepth?: number
  }
): Promise<RewrittenCss> {
  const normalizedCurrent = currentPath.startsWith('/') ? currentPath : `/${currentPath}`
  const visited = options.visited ?? new Set<string>([normalizedCurrent])
  const maxDepth = options.maxDepth ?? 8
  const assetPaths = new Set<string>()
  const importPaths = new Set<string>()

  let root: ReturnType<typeof postcss.parse>
  try {
    root = postcss.parse(cssText)
  } catch {
    return { css: cssText, assetPaths: [], importPaths: [] }
  }

  // 1. @import を解決して展開（循環防止・深さ制限あり）
  const importRules: postcss.AtRule[] = []
  root.walkAtRules('import', (rule) => {
    importRules.push(rule)
  })

  for (const rule of importRules) {
    const parsedParams = valueParser(rule.params)
    let rawHref = ''
    let foundIndex = -1
    for (let i = 0; i < parsedParams.nodes.length; i++) {
      const node = parsedParams.nodes[i]!
      if (node.type === 'string') {
        rawHref = node.value
        foundIndex = i
        break
      }
      if (node.type === 'function' && node.value.toLowerCase() === 'url') {
        const inner = node.nodes.find(n => n.type === 'string' || n.type === 'word')
        if (inner) {
          rawHref = inner.value
          foundIndex = i
          break
        }
      }
    }
    if (!rawHref || !isLocalCssUrl(rawHref)) continue
    const resolved = resolveWithinRoot(rootPath, rawHref, normalizedCurrent)
    if (!resolved) {
      rule.remove()
      continue
    }
    importPaths.add(resolved.relativePath)

    if (options.resolveImport && !visited.has(resolved.relativePath) && visited.size < maxDepth) {
      visited.add(resolved.relativePath)
      const importedCss = await options.resolveImport(resolved.relativePath)
      if (importedCss !== null) {
        const nested = await rewriteCssAsync(importedCss, resolved.relativePath, rootPath, {
          ...options,
          visited
        })
        for (const p of nested.assetPaths) assetPaths.add(p)
        for (const p of nested.importPaths) importPaths.add(p)
        const restMedia = parsedParams.nodes.slice(foundIndex + 1).map(n => valueParser.stringify(n)).join('').trim()
        const wrapped = restMedia ? `@media ${restMedia} {\n${nested.css}\n}` : nested.css
        try {
          rule.replaceWith(postcss.parse(wrapped))
        } catch {
          rule.remove()
        }
        continue
      }
    }
    rule.remove()
  }

  // 2. Declaration 内の url(...) を安全に書き換え
  const decls: postcss.Declaration[] = []
  root.walkDecls((decl) => {
    if (decl.value.toLowerCase().includes('url(')) decls.push(decl)
  })

  for (const decl of decls) {
    const parsed = valueParser(decl.value)
    const replacements: Array<{ node: valueParser.FunctionNode, path: string }> = []
    parsed.walk((node) => {
      if (node.type !== 'function' || node.value.toLowerCase() !== 'url') return
      const arg = node.nodes.find(n => n.type === 'string' || n.type === 'word')
      if (!arg) return
      const rawUrl = arg.value.trim()
      if (!isLocalCssUrl(rawUrl)) return
      const resolved = resolveWithinRoot(rootPath, rawUrl, normalizedCurrent)
      if (!resolved) return
      assetPaths.add(resolved.relativePath)
      replacements.push({ node, path: resolved.relativePath })
    })
    for (const item of replacements) {
      const nextUrl = await options.rewriteAssetUrl(item.path)
      if (nextUrl) {
        item.node.nodes = [{
          type: 'string',
          value: nextUrl,
          quote: '"',
          sourceIndex: 0,
          sourceEndIndex: nextUrl.length
        }]
      }
    }
    decl.value = parsed.toString()
  }

  return {
    css: root.toString(),
    assetPaths: [...assetPaths],
    importPaths: [...importPaths]
  }
}

export interface HtmlScriptDescriptor {
  kind: 'classic' | 'module'
  inline: boolean
  srcPath?: string
  externalSrc?: string
  code?: string
  async?: boolean
  defer?: boolean
}

export interface HtmlStylesheetDescriptor {
  inline: boolean
  hrefPath?: string
  externalHref?: string
  css?: string
  media?: string
}

export interface TransformedHtmlDocument {
  title: string
  bodyHtml: string
  headHtml: string
  htmlAttributes: Record<string, string>
  bodyAttributes: Record<string, string>
  stylesheets: HtmlStylesheetDescriptor[]
  scripts: HtmlScriptDescriptor[]
  localAssets: string[]
  blockedExternalUrls: Array<{ url: string, resourceType: string }>
}

const DANGEROUS_ATTR_SCHEME = /^\s*(?:javascript|vbscript):/i
const HTTP_URL_PATTERN = /^https?:\/\//i
const STRIPPED_LINK_RELS = new Set([
  'preload',
  'modulepreload',
  'prefetch',
  'dns-prefetch',
  'preconnect',
  'prerender',
  'pingback',
  'icon',
  'shortcut',
  'apple-touch-icon',
  'apple-touch-startup-image',
  'mask-icon',
  'manifest'
])
const EMBEDDED_FRAME_TAGS = new Set(['iframe', 'frame', 'frameset', 'object', 'embed', 'applet'])
const EMBEDDED_URL_ATTRS = new Set(['src', 'srcdoc', 'data', 'codebase', 'archive'])
const MEDIA_SRC_TAGS = new Set(['img', 'source', 'audio', 'video', 'track'])
const SVG_REF_TAGS = new Set(['image', 'use', 'feimage'])

type Parse5Node = DefaultTreeAdapterTypes.Node
type Parse5Element = DefaultTreeAdapterTypes.Element
type Parse5ParentNode = DefaultTreeAdapterTypes.ParentNode
type Parse5Attr = DefaultTreeAdapterTypes.Element['attrs'][number]

function isParse5Element(node: Parse5Node): node is Parse5Element {
  return 'tagName' in node && typeof (node as Parse5Element).tagName === 'string'
}

function isParse5Parent(node: Parse5Node): node is Parse5ParentNode {
  return 'childNodes' in node && Array.isArray((node as Parse5ParentNode).childNodes)
}

function attrFullName(attr: Parse5Attr): string {
  return attr.prefix ? `${attr.prefix}:${attr.name}` : attr.name
}

function getAttr(el: Parse5Element, targetName: string): string | null {
  const lower = targetName.toLowerCase()
  for (const attr of el.attrs) {
    if (attrFullName(attr).toLowerCase() === lower) return attr.value
  }
  return null
}

function setAttr(el: Parse5Element, name: string, value: string): void {
  const lower = name.toLowerCase()
  const existing = el.attrs.find(attr => attrFullName(attr).toLowerCase() === lower)
  if (existing) {
    existing.value = value
  } else {
    el.attrs.push({ name, value })
  }
}

function removeAttr(el: Parse5Element, targetName: string): void {
  const lower = targetName.toLowerCase()
  el.attrs = el.attrs.filter(attr => attrFullName(attr).toLowerCase() !== lower)
}

function hasAttr(el: Parse5Element, targetName: string): boolean {
  return getAttr(el, targetName) !== null
}

function getTextContent(node: Parse5Node): string {
  if (node.nodeName === '#text' && 'value' in node && typeof node.value === 'string') {
    return node.value
  }
  if (isParse5Parent(node)) {
    return node.childNodes.map(getTextContent).join('')
  }
  return ''
}

function findDirectChildElement(parent: Parse5ParentNode, tagName: string): Parse5Element | null {
  const lower = tagName.toLowerCase()
  for (const child of parent.childNodes) {
    if (isParse5Element(child) && child.tagName.toLowerCase() === lower) return child
  }
  return null
}

function collectElementAttributes(el: Parse5Element | null): Record<string, string> {
  const attrs: Record<string, string> = {}
  if (!el) return attrs
  for (const attr of el.attrs) {
    const fullName = attrFullName(attr)
    if (fullName.toLowerCase().startsWith('on')) continue
    attrs[fullName] = attr.value
  }
  return attrs
}

function isLocalAttrUrl(raw: string | null): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.startsWith('#')) return null
  if (/^(?:https?:|data:|blob:|mailto:|tel:|javascript:|vbscript:)/i.test(trimmed)) return null
  return trimmed
}

function isExternalUrlAllowed(rawUrl: string, allowedOrigins: ReadonlySet<string> | null): boolean {
  if (allowedOrigins === null) return true
  try {
    const origin = normalizeHttpOrigin(new URL(rawUrl).origin)
    return Boolean(origin && allowedOrigins.has(origin))
  } catch {
    return false
  }
}

/**
 * `srcset` 文字列を個別候補へ分割する（`data:` URI 内のカンマを壊さない）。
 */
function parseSrcsetEntries(raw: string): Array<{ url: string, descriptor: string }> {
  const out: Array<{ url: string, descriptor: string }> = []
  let i = 0
  const len = raw.length
  while (i < len) {
    while (i < len && (raw[i] === ' ' || raw[i] === '\t' || raw[i] === '\n' || raw[i] === '\r' || raw[i] === ',')) i++
    if (i >= len) break
    const urlStart = i
    if (raw.slice(i, i + 5).toLowerCase() === 'data:') {
      while (i < len && !/\s/.test(raw[i]!)) i++
    } else {
      while (i < len && !/[\s,]/.test(raw[i]!)) i++
    }
    const url = raw.slice(urlStart, i)
    const descStart = i
    while (i < len && raw[i] !== ',') i++
    const descriptor = raw.slice(descStart, i).trim()
    if (url) out.push({ url, descriptor })
    if (i < len && raw[i] === ',') i++
  }
  return out
}

function sanitizeInlineStyleAttr(
  styleText: string,
  allowedOrigins: ReadonlySet<string>,
  blockedExternalUrls: Array<{ url: string, resourceType: string }>
): string {
  if (!styleText.toLowerCase().includes('url(')) return styleText
  const parsed = valueParser(styleText)
  parsed.walk((node) => {
    if (node.type !== 'function' || node.value.toLowerCase() !== 'url') return
    const arg = node.nodes.find(n => n.type === 'string' || n.type === 'word')
    if (!arg) return
    const rawUrl = arg.value.trim()
    if (HTTP_URL_PATTERN.test(rawUrl) && !isExternalUrlAllowed(rawUrl, allowedOrigins)) {
      blockedExternalUrls.push({ url: rawUrl, resourceType: 'style' })
      node.nodes = [{
        type: 'string',
        value: '',
        quote: '"',
        sourceIndex: 0,
        sourceEndIndex: 0
      }]
    }
  })
  return parsed.toString()
}

/**
 * ネットワークアクセスおよび DOM インスタンス化を一切行わない純粋 JS HTML5 パーサー (`parse5`) を用いて
 * HTML を解析し、ローカル参照資産・スタイルシート・スクリプトを実行順序を保った安全な構造へ変換する。
 * `allowScripts: false` 時はすべてのスクリプトとインラインイベントを除去する。
 * `allowedOrigins` が指定された場合、未許可オリジンの外部リソース参照およびリソースヒントも解析段階で遮断する。
 */
export function transformHtmlDocument(
  html: string,
  currentPath: string,
  rootPath: string,
  options: { allowScripts: boolean, allowedOrigins?: readonly string[] }
): TransformedHtmlDocument {
  const normalizedCurrent = currentPath.startsWith('/') ? currentPath : `/${currentPath}`
  const allowedOriginsSet: ReadonlySet<string> | null = options.allowedOrigins
    ? new Set(
        options.allowedOrigins
          .map(o => normalizeHttpOrigin(o))
          .filter((o): o is string => Boolean(o))
      )
    : null

  const doc = parseHtml(html)
  const htmlEl = findDirectChildElement(doc, 'html')
  const headEl = htmlEl ? findDirectChildElement(htmlEl, 'head') : null
  const bodyEl = htmlEl ? findDirectChildElement(htmlEl, 'body') : null

  let title = ''
  const stylesheets: HtmlStylesheetDescriptor[] = []
  const scripts: HtmlScriptDescriptor[] = []
  const localAssets = new Set<string>()
  const blockedExternalUrls: Array<{ url: string, resourceType: string }> = []

  const processChildren = (parent: Parse5ParentNode): void => {
    const kept: DefaultTreeAdapterTypes.ChildNode[] = []
    for (const child of parent.childNodes) {
      if (!isParse5Element(child)) {
        kept.push(child)
        continue
      }
      const tag = child.tagName.toLowerCase()

      // 1. ユーザー HTML 側の <base> と CSP / refresh <meta> を除去
      if (tag === 'base') continue
      if (tag === 'meta') {
        const equiv = getAttr(child, 'http-equiv')?.trim().toLowerCase()
        if (equiv === 'content-security-policy' || equiv === 'refresh') continue
      }

      // 2. <title> は親へ渡すため抽出して除去
      if (tag === 'title') {
        if (!title) title = getTextContent(child).trim()
        continue
      }

      // 3. <style> 収集
      if (tag === 'style') {
        stylesheets.push({
          inline: true,
          css: getTextContent(child),
          media: getAttr(child, 'media') ?? undefined
        })
        continue
      }

      // 4. <link> 処理（stylesheet 収集 + すべてのリソースヒント／ファビコン／manifest を遮断）
      if (tag === 'link') {
        const relTokens = (getAttr(child, 'rel') ?? '').toLowerCase().split(/\s+/).filter(Boolean)
        const rawHref = (getAttr(child, 'href') ?? '').trim()
        const media = getAttr(child, 'media') ?? undefined
        if (relTokens.includes('stylesheet')) {
          if (isLocalAttrUrl(rawHref)) {
            const resolved = resolveWithinRoot(rootPath, rawHref, normalizedCurrent)
            if (resolved) stylesheets.push({ inline: false, hrefPath: resolved.relativePath, media })
          } else if (HTTP_URL_PATTERN.test(rawHref)) {
            if (isExternalUrlAllowed(rawHref, allowedOriginsSet)) {
              stylesheets.push({ inline: false, externalHref: rawHref, media })
            } else {
              blockedExternalUrls.push({ url: rawHref, resourceType: 'stylesheet' })
            }
          }
          continue
        }
        if (relTokens.some(token => STRIPPED_LINK_RELS.has(token))) {
          if (HTTP_URL_PATTERN.test(rawHref) && !isExternalUrlAllowed(rawHref, allowedOriginsSet)) {
            blockedExternalUrls.push({ url: rawHref, resourceType: 'link-hint' })
          }
          continue
        }
        if (HTTP_URL_PATTERN.test(rawHref) && !isExternalUrlAllowed(rawHref, allowedOriginsSet)) {
          blockedExternalUrls.push({ url: rawHref, resourceType: 'link' })
          continue
        }
      }

      // 5. <script> 収集（ドキュメント登場順を保持）
      if (tag === 'script') {
        const rawType = (getAttr(child, 'type') ?? '').trim().toLowerCase()
        const isImportMap = rawType === 'importmap'
        const isNonExecutableData = Boolean(
          rawType
          && rawType !== 'module'
          && rawType !== 'text/javascript'
          && rawType !== 'application/javascript'
          && rawType !== 'application/ecmascript'
          && rawType !== 'text/ecmascript'
          && !isImportMap
        )
        if (!isNonExecutableData) {
          if (!options.allowScripts || isImportMap) {
            continue
          }
          const kind: 'classic' | 'module' = rawType === 'module' ? 'module' : 'classic'
          const rawSrc = (getAttr(child, 'src') ?? '').trim()
          if (rawSrc) {
            if (isLocalAttrUrl(rawSrc)) {
              const resolved = resolveWithinRoot(rootPath, rawSrc, normalizedCurrent)
              if (resolved) {
                scripts.push({
                  kind,
                  inline: false,
                  srcPath: resolved.relativePath,
                  async: hasAttr(child, 'async'),
                  defer: hasAttr(child, 'defer')
                })
              }
            } else if (HTTP_URL_PATTERN.test(rawSrc)) {
              if (isExternalUrlAllowed(rawSrc, allowedOriginsSet)) {
                scripts.push({
                  kind,
                  inline: false,
                  externalSrc: rawSrc,
                  async: hasAttr(child, 'async'),
                  defer: hasAttr(child, 'defer')
                })
              } else {
                blockedExternalUrls.push({ url: rawSrc, resourceType: 'script' })
              }
            }
          } else {
            scripts.push({
              kind,
              inline: true,
              code: getTextContent(child)
            })
          }
          continue
        }
      }

      // 6. ネスト iframe / プラグイン要素のネットワーク取得源を無害化（CSP frame-src/object-src 'none' との多層防御）
      if (EMBEDDED_FRAME_TAGS.has(tag)) {
        for (const attrName of EMBEDDED_URL_ATTRS) {
          const val = getAttr(child, attrName)
          if (val !== null) {
            if (HTTP_URL_PATTERN.test(val.trim())) {
              blockedExternalUrls.push({ url: val.trim(), resourceType: tag })
            }
            removeAttr(child, attrName)
          }
        }
      }

      // 7. JS 無効時は全要素のインラインイベントハンドラと javascript:/vbscript: URL を除去
      if (!options.allowScripts) {
        child.attrs = child.attrs.filter((attr) => {
          const name = attrFullName(attr).toLowerCase()
          if (name.startsWith('on')) return false
          if (['href', 'src', 'action', 'formaction', 'xlink:href', 'poster', 'data', 'srcset'].includes(name) && DANGEROUS_ATTR_SCHEME.test(attr.value)) {
            return false
          }
          return true
        })
      }

      // 8. インライン style 属性内の未許可外部 url(...) を遮断
      if (allowedOriginsSet !== null) {
        const inlineStyle = getAttr(child, 'style')
        if (inlineStyle) {
          setAttr(child, 'style', sanitizeInlineStyleAttr(inlineStyle, allowedOriginsSet, blockedExternalUrls))
        }
        const bg = getAttr(child, 'background')
        if (bg && HTTP_URL_PATTERN.test(bg.trim()) && !isExternalUrlAllowed(bg.trim(), allowedOriginsSet)) {
          blockedExternalUrls.push({ url: bg.trim(), resourceType: 'image' })
          removeAttr(child, 'background')
        }
      }

      // 9. 画像・メディア・トラック・input[type=image] の src / poster / srcset を解決・隔離
      const isInputImage = tag === 'input' && (getAttr(child, 'type') ?? '').trim().toLowerCase() === 'image'
      if (MEDIA_SRC_TAGS.has(tag) || isInputImage) {
        const rawSrc = getAttr(child, 'src')
        if (rawSrc !== null) {
          const localSrc = isLocalAttrUrl(rawSrc)
          if (localSrc) {
            const resolved = resolveWithinRoot(rootPath, localSrc, normalizedCurrent)
            if (resolved) {
              localAssets.add(resolved.relativePath)
              setAttr(child, 'data-txun-src', resolved.relativePath)
            }
            removeAttr(child, 'src')
          } else if (HTTP_URL_PATTERN.test(rawSrc.trim()) && !isExternalUrlAllowed(rawSrc.trim(), allowedOriginsSet)) {
            blockedExternalUrls.push({ url: rawSrc.trim(), resourceType: tag })
            removeAttr(child, 'src')
          }
        }

        if (tag === 'video') {
          const rawPoster = getAttr(child, 'poster')
          if (rawPoster !== null) {
            const localPoster = isLocalAttrUrl(rawPoster)
            if (localPoster) {
              const resolved = resolveWithinRoot(rootPath, localPoster, normalizedCurrent)
              if (resolved) {
                localAssets.add(resolved.relativePath)
                setAttr(child, 'data-txun-poster', resolved.relativePath)
              }
              removeAttr(child, 'poster')
            } else if (HTTP_URL_PATTERN.test(rawPoster.trim()) && !isExternalUrlAllowed(rawPoster.trim(), allowedOriginsSet)) {
              blockedExternalUrls.push({ url: rawPoster.trim(), resourceType: 'image' })
              removeAttr(child, 'poster')
            }
          }
        }

        if (tag === 'img' || tag === 'source') {
          const rawSrcset = getAttr(child, 'srcset')
          if (rawSrcset !== null) {
            const entries = parseSrcsetEntries(rawSrcset)
            const localEntries: string[] = []
            const safePassthrough: string[] = []
            for (const entry of entries) {
              const localUrl = isLocalAttrUrl(entry.url)
              if (localUrl) {
                const resolved = resolveWithinRoot(rootPath, localUrl, normalizedCurrent)
                if (resolved) {
                  localAssets.add(resolved.relativePath)
                  localEntries.push(entry.descriptor ? `${resolved.relativePath} ${entry.descriptor}` : resolved.relativePath)
                }
              } else if (HTTP_URL_PATTERN.test(entry.url)) {
                if (isExternalUrlAllowed(entry.url, allowedOriginsSet)) {
                  safePassthrough.push(entry.descriptor ? `${entry.url} ${entry.descriptor}` : entry.url)
                } else {
                  blockedExternalUrls.push({ url: entry.url, resourceType: 'image' })
                }
              } else if (!DANGEROUS_ATTR_SCHEME.test(entry.url)) {
                safePassthrough.push(entry.descriptor ? `${entry.url} ${entry.descriptor}` : entry.url)
              }
            }
            removeAttr(child, 'srcset')
            if (localEntries.length > 0) {
              setAttr(child, 'data-txun-srcset', localEntries.join(', '))
            } else if (safePassthrough.length > 0) {
              setAttr(child, 'srcset', safePassthrough.join(', '))
            }
          }
        }
      }

      // 10. SVG <image> / <use> / <feImage> の href / xlink:href を解決・隔離
      if (SVG_REF_TAGS.has(tag)) {
        for (const refAttr of ['href', 'xlink:href'] as const) {
          const rawRef = getAttr(child, refAttr)
          if (rawRef === null) continue
          const trimmedRef = rawRef.trim()
          if (trimmedRef.startsWith('#')) continue
          const localRef = isLocalAttrUrl(trimmedRef)
          if (localRef) {
            const resolved = resolveWithinRoot(rootPath, localRef, normalizedCurrent)
            if (resolved) {
              localAssets.add(resolved.relativePath)
              setAttr(child, refAttr === 'href' ? 'data-txun-href' : 'data-txun-xlink-href', resolved.relativePath)
            }
            removeAttr(child, refAttr)
          } else if (HTTP_URL_PATTERN.test(trimmedRef) && !isExternalUrlAllowed(trimmedRef, allowedOriginsSet)) {
            blockedExternalUrls.push({ url: trimmedRef, resourceType: 'svg' })
            removeAttr(child, refAttr)
          }
        }
      }

      // 子要素および <template> フラグメントを再帰処理
      if (isParse5Parent(child)) {
        processChildren(child)
      }
      if ('content' in child && child.content && isParse5Parent(child.content as Parse5Node)) {
        processChildren(child.content as Parse5ParentNode)
      }

      kept.push(child)
    }
    parent.childNodes = kept
  }

  if (headEl) processChildren(headEl)
  if (bodyEl) processChildren(bodyEl)

  // body / html 属性側の未許可 background も除去
  const htmlAttributes = collectElementAttributes(htmlEl)
  const bodyAttributes = collectElementAttributes(bodyEl)
  if (allowedOriginsSet !== null && bodyAttributes.background) {
    const bg = bodyAttributes.background.trim()
    if (HTTP_URL_PATTERN.test(bg) && !isExternalUrlAllowed(bg, allowedOriginsSet)) {
      blockedExternalUrls.push({ url: bg, resourceType: 'image' })
      delete bodyAttributes.background
    }
  }
  if (allowedOriginsSet !== null && bodyAttributes.style) {
    bodyAttributes.style = sanitizeInlineStyleAttr(bodyAttributes.style, allowedOriginsSet, blockedExternalUrls)
  }

  return {
    title,
    headHtml: headEl ? serializeHtml(headEl) : '',
    bodyHtml: bodyEl ? serializeHtml(bodyEl) : '',
    htmlAttributes,
    bodyAttributes,
    stylesheets,
    scripts,
    localAssets: [...localAssets],
    blockedExternalUrls
  }
}

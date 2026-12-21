import { parse as parseJs } from 'acorn'
import postcss from 'postcss'
import valueParser from 'postcss-value-parser'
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
}

const DANGEROUS_ATTR_SCHEME = /^\s*(?:javascript|vbscript):/i

function collectElementAttributes(el: Element | null): Record<string, string> {
  const attrs: Record<string, string> = {}
  if (!el) return attrs
  for (const attr of Array.from(el.attributes)) {
    if (attr.name.toLowerCase().startsWith('on')) continue
    attrs[attr.name] = attr.value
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

/**
 * ブラウザ標準 `DOMParser` を用いて HTML を解析し、ローカル参照資産・スタイルシート・スクリプトを
 * 実行順序を保った構造へ変換する。`allowScripts: false` 時はすべてのスクリプトとインラインイベントを除去する。
 */
export function transformHtmlDocument(
  html: string,
  currentPath: string,
  rootPath: string,
  options: { allowScripts: boolean }
): TransformedHtmlDocument {
  const normalizedCurrent = currentPath.startsWith('/') ? currentPath : `/${currentPath}`
  const doc = new DOMParser().parseFromString(html, 'text/html')

  // ユーザー HTML 側の <base> と CSP <meta> を除去（サンドボックス側 CSP と解決基準を保護）
  for (const meta of Array.from(doc.querySelectorAll('meta[http-equiv]'))) {
    const equiv = meta.getAttribute('http-equiv')?.toLowerCase()
    if (equiv === 'content-security-policy' || equiv === 'refresh') meta.remove()
  }
  for (const base of Array.from(doc.querySelectorAll('base'))) base.remove()

  const title = doc.querySelector('title')?.textContent?.trim() ?? ''
  const stylesheets: HtmlStylesheetDescriptor[] = []
  const scripts: HtmlScriptDescriptor[] = []
  const localAssets = new Set<string>()

  // スタイルシート収集（<link rel="stylesheet"> と <style>）
  for (const el of Array.from(doc.querySelectorAll('link[rel], style'))) {
    if (el.tagName === 'STYLE') {
      stylesheets.push({ inline: true, css: el.textContent ?? '' })
      el.remove()
      continue
    }
    const rel = el.getAttribute('rel')?.toLowerCase().split(/\s+/) ?? []
    if (rel.includes('stylesheet')) {
      const rawHref = el.getAttribute('href')?.trim() ?? ''
      const media = el.getAttribute('media') ?? undefined
      if (isLocalAttrUrl(rawHref)) {
        const resolved = resolveWithinRoot(rootPath, rawHref, normalizedCurrent)
        if (resolved) stylesheets.push({ inline: false, hrefPath: resolved.relativePath, media })
      } else if (/^https?:\/\//i.test(rawHref)) {
        stylesheets.push({ inline: false, externalHref: rawHref, media })
      }
      el.remove()
    } else if (rel.includes('modulepreload') || rel.includes('preload')) {
      el.remove()
    }
  }

  // スクリプト処理（ドキュメント登場順を保持）
  for (const el of Array.from(doc.querySelectorAll('script'))) {
    const rawType = el.getAttribute('type')?.trim().toLowerCase() ?? ''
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
    if (isNonExecutableData) continue
    if (!options.allowScripts) {
      el.remove()
      continue
    }
    if (isImportMap) {
      el.remove()
      continue
    }
    const kind: 'classic' | 'module' = rawType === 'module' ? 'module' : 'classic'
    const rawSrc = el.getAttribute('src')?.trim() ?? ''
    if (rawSrc) {
      if (isLocalAttrUrl(rawSrc)) {
        const resolved = resolveWithinRoot(rootPath, rawSrc, normalizedCurrent)
        if (resolved) {
          scripts.push({
            kind,
            inline: false,
            srcPath: resolved.relativePath,
            async: el.hasAttribute('async'),
            defer: el.hasAttribute('defer')
          })
        }
      } else if (/^https?:\/\//i.test(rawSrc)) {
        scripts.push({
          kind,
          inline: false,
          externalSrc: rawSrc,
          async: el.hasAttribute('async'),
          defer: el.hasAttribute('defer')
        })
      }
    } else {
      scripts.push({
        kind,
        inline: true,
        code: el.textContent ?? ''
      })
    }
    el.remove()
  }

  // JS 無効時は全要素のインラインイベントハンドラと javascript: URL を除去
  if (!options.allowScripts) {
    for (const el of Array.from(doc.querySelectorAll('*'))) {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase()
        if (name.startsWith('on')) {
          el.removeAttribute(attr.name)
        } else if (['href', 'src', 'action', 'formaction', 'xlink:href'].includes(name) && DANGEROUS_ATTR_SCHEME.test(attr.value)) {
          el.removeAttribute(attr.name)
        }
      }
    }
  }

  // ローカル画像・メディア・SVG 参照をマーク（img / source / audio / video / input[type=image]）
  for (const el of Array.from(doc.querySelectorAll('img[src], source[src], audio[src], video[src], video[poster], input[type="image"][src]'))) {
    const attrName = el.hasAttribute('poster') && el.tagName === 'VIDEO' && !el.hasAttribute('src') ? 'poster' : 'src'
    const raw = isLocalAttrUrl(el.getAttribute(attrName))
    if (raw) {
      const resolved = resolveWithinRoot(rootPath, raw, normalizedCurrent)
      if (resolved) {
        localAssets.add(resolved.relativePath)
        el.setAttribute(`data-txun-${attrName}`, resolved.relativePath)
        el.removeAttribute(attrName)
      }
    }
    if (el.tagName === 'VIDEO' && el.hasAttribute('poster')) {
      const rawPoster = isLocalAttrUrl(el.getAttribute('poster'))
      if (rawPoster) {
        const resolved = resolveWithinRoot(rootPath, rawPoster, normalizedCurrent)
        if (resolved) {
          localAssets.add(resolved.relativePath)
          el.setAttribute('data-txun-poster', resolved.relativePath)
          el.removeAttribute('poster')
        }
      }
    }
  }

  // タイトルは親へ渡すため head から残余メタのみ抽出
  const headClone = doc.head.cloneNode(true) as HTMLElement
  for (const titleEl of Array.from(headClone.querySelectorAll('title'))) titleEl.remove()

  return {
    title,
    headHtml: headClone.innerHTML,
    bodyHtml: doc.body.innerHTML,
    htmlAttributes: collectElementAttributes(doc.documentElement),
    bodyAttributes: collectElementAttributes(doc.body),
    stylesheets,
    scripts,
    localAssets: [...localAssets]
  }
}

import path from 'node:path'
import MarkdownIt from 'markdown-it'
import { createHighlighter } from 'shiki'
import type { Highlighter } from 'shiki'
import YAML from 'yaml'
import type {
  DocsCodeBlockMeta,
  DocsHeading,
  DocsLocale,
  DocsPage,
  DocsSectionId
} from '../runtime/types.ts'
import { HeadingSlugger, githubSlug } from './slug.ts'

/** Markdown 原本の Frontmatter 定義。 */
export interface DocsFrontmatter {
  id: string
  title: string
  description: string
  section: DocsSectionId
  order: number
  keywords?: string[]
  apiGroup?: string
}

/** Markdown 内のリンク検証用レコード。 */
export interface ExtractedDocLink {
  rawHref: string
  kind: 'relative-md' | 'txun-docs' | 'hash-only' | 'external'
  targetPageId?: string
  targetAnchor?: string
  targetFilePath?: string
}

/** 検索インデックス生成用にセクション分割されたプレーンテキスト。 */
export interface MarkdownSearchSection {
  heading: string
  anchor: string
  body: string
}

/** Markdown 1 ページのビルド結果（検証用メタデータ付き）。 */
export interface RenderedMarkdownResult {
  page: DocsPage
  links: ExtractedDocLink[]
  searchSections: MarkdownSearchSection[]
  explicitAnchors: Set<string>
  githubAnchors: Set<string>
}

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/
const EXPLICIT_ANCHOR_LINE_RE = /^\s*<a\s+(?:id|name)=["']([a-z0-9][a-z0-9_-]*)["']\s*><\/a>\s*$/i
const CALLOUT_START_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i

const SUPPORTED_SHIKI_LANGS = [
  'ts',
  'tsx',
  'js',
  'jsx',
  'vue',
  'bash',
  'sh',
  'json',
  'html',
  'css',
  'scss',
  'yaml',
  'markdown',
  'md',
  'text'
] as const

const LANG_ALIASES: Record<string, string> = {
  typescript: 'ts',
  javascript: 'js',
  shell: 'bash',
  zsh: 'bash',
  yml: 'yaml',
  txt: 'text',
  plaintext: 'text'
}

let cachedHighlighter: Promise<Highlighter> | undefined

/** Shiki ハイライターをビルドプロセス内で 1 度だけ初期化する。 */
export function getDocsHighlighter(): Promise<Highlighter> {
  if (!cachedHighlighter) {
    cachedHighlighter = createHighlighter({
      themes: ['github-light', 'github-dark'],
      langs: [...SUPPORTED_SHIKI_LANGS]
    })
  }
  return cachedHighlighter
}

/** 任意コードを Shiki デュアルテーマ HTML へ変換する。 */
export function highlightCode(highlighter: Highlighter, code: string, rawLang: string): string {
  const normalized = LANG_ALIASES[rawLang.toLowerCase()] ?? rawLang.toLowerCase()
  const lang = (SUPPORTED_SHIKI_LANGS as readonly string[]).includes(normalized) ? normalized : 'text'
  return highlighter.codeToHtml(code.replace(/\n$/, ''), {
    lang,
    themes: {
      light: 'github-light',
      dark: 'github-dark'
    },
    defaultColor: false
  })
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

/** Frontmatter と本文を分離して解析する。 */
export function parseFrontmatter(raw: string, filePath: string): { data: DocsFrontmatter, body: string } {
  const match = FRONTMATTER_RE.exec(raw)
  if (!match?.[1] || match[2] === undefined) {
    throw new Error(`Missing YAML frontmatter in ${filePath}`)
  }
  const parsed = YAML.parse(match[1]) as Partial<DocsFrontmatter> | null
  if (!parsed || typeof parsed !== 'object') {
    throw new Error(`Invalid YAML frontmatter in ${filePath}`)
  }
  const { id, title, description, section, order } = parsed
  if (!id || typeof id !== 'string') throw new Error(`Missing frontmatter "id" in ${filePath}`)
  if (!title || typeof title !== 'string') throw new Error(`Missing frontmatter "title" in ${filePath}`)
  if (!description || typeof description !== 'string') throw new Error(`Missing frontmatter "description" in ${filePath}`)
  if (section !== 'guide' && section !== 'api' && section !== 'cookbook') {
    throw new Error(`Invalid frontmatter "section" (${String(section)}) in ${filePath}`)
  }
  if (typeof order !== 'number' || Number.isNaN(order)) {
    throw new Error(`Missing numeric frontmatter "order" in ${filePath}`)
  }

  return {
    data: {
      id: id.trim(),
      title: title.trim(),
      description: description.trim(),
      section,
      order,
      keywords: Array.isArray(parsed.keywords) ? parsed.keywords.map(k => String(k).trim()).filter(Boolean) : [],
      apiGroup: typeof parsed.apiGroup === 'string' && parsed.apiGroup.trim() ? parsed.apiGroup.trim() : undefined
    },
    body: match[2]
  }
}

interface ParsedFenceInfo {
  lang: string
  title?: string
  sample?: string
}

function parseFenceInfo(info: string): ParsedFenceInfo {
  const trimmed = info.trim()
  if (!trimmed) return { lang: 'text' }
  const firstSpace = trimmed.search(/\s/)
  const lang = firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace)
  const meta = firstSpace === -1 ? '' : trimmed.slice(firstSpace + 1)

  const titleMatch = /title="([^"]+)"/.exec(meta) ?? /title='([^']+)'/.exec(meta)
  const sampleMatch = /sample="([^"]+)"/.exec(meta) ?? /sample='([^']+)'/.exec(meta)
  return {
    lang: lang.toLowerCase(),
    title: titleMatch?.[1],
    sample: sampleMatch?.[1]
  }
}

function stripMarkdownToPlainText(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, (block) => {
      // コードブロック内の識別子（関数名等）は検索可能にしつつ記号を減らす
      return block.replace(/^```[^\n]*\n?|\n?```$/g, ' ').replace(/[^\w\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]+/g, ' ')
    })
    .replace(/<a\s+(?:id|name)=["'][^"']+["']\s*><\/a>/gi, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^>\s*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/gim, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractSectionsForSearch(
  body: string,
  pageTitle: string,
  headings: readonly DocsHeading[]
): MarkdownSearchSection[] {
  const lines = body.split(/\r?\n/)
  const sections: MarkdownSearchSection[] = []
  let currentHeading = pageTitle
  let currentAnchor = ''
  let buffer: string[] = []
  let headingIdx = 0
  let inFence = false

  const flush = (): void => {
    const plain = stripMarkdownToPlainText(buffer.join('\n'))
    if (plain || currentAnchor === '') {
      sections.push({
        heading: currentHeading,
        anchor: currentAnchor,
        body: plain
      })
    }
    buffer = []
  }

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence
      buffer.push(line)
      continue
    }
    if (!inFence) {
      const headingMatch = /^(#{2,3})\s+(.+?)\s*$/.exec(line)
      if (headingMatch) {
        flush()
        const matchedHeading = headings[headingIdx]
        headingIdx++
        currentHeading = matchedHeading?.text ?? headingMatch[2] ?? pageTitle
        currentAnchor = matchedHeading?.id ?? ''
        continue
      }
    }
    buffer.push(line)
  }
  flush()

  return sections
}

function resolveRelativeMdPageId(
  currentFilePath: string,
  localeRootDir: string,
  rawHref: string
): { pageId: string, anchor: string, targetFilePath: string } | undefined {
  const hashIndex = rawHref.indexOf('#')
  const filePart = hashIndex === -1 ? rawHref : rawHref.slice(0, hashIndex)
  const anchor = hashIndex === -1 ? '' : decodeURIComponent(rawHref.slice(hashIndex + 1)).trim()
  if (!filePart.endsWith('.md')) return undefined

  const resolvedFile = path.resolve(path.dirname(currentFilePath), filePart)
  const relToLocale = path.relative(localeRootDir, resolvedFile).replaceAll('\\', '/')
  if (relToLocale.startsWith('..')) return undefined

  const pageId = relToLocale.replace(/\.md$/i, '')
  return { pageId, anchor, targetFilePath: resolvedFile }
}

/**
 * 1 ページ分の Markdown 原本を HTML・見出し・コードブロック・リンク・検索セクションへ変換する。
 * GitHub 互換の `<a id="..."></a>` 直後見出しアンカーと `> [!NOTE]` 系コールアウトに対応する。
 */
export async function renderMarkdownPage(options: {
  rawMarkdown: string
  filePath: string
  repoRoot: string
  localeRootDir: string
  locale: DocsLocale
  highlighter?: Highlighter
}): Promise<RenderedMarkdownResult> {
  const { rawMarkdown, filePath, repoRoot, localeRootDir, locale } = options
  const highlighter = options.highlighter ?? await getDocsHighlighter()
  const { data: fm, body } = parseFrontmatter(rawMarkdown, filePath)

  const md = new MarkdownIt({
    html: true,
    linkify: false,
    typographer: false
  })

  const headings: DocsHeading[] = []
  const codeBlocks: DocsCodeBlockMeta[] = []
  const links: ExtractedDocLink[] = []
  const slugger = new HeadingSlugger()
  const githubOnlySlugger = new HeadingSlugger()
  const explicitAnchors = new Set<string>()
  const githubAnchors = new Set<string>()

  const TokenCtor = new md.core.State('', md, {}).Token

  // 1. `<a id="..."></a>` 直後の見出しにアンカーを関連付け、空のタグ/段落を除去する前処理
  const tokens = md.parse(body, {})
  const headingAnchorMap = new Map<number, string>()

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (!token) continue

    if (token.type === 'html_block') {
      const anchorMatch = EXPLICIT_ANCHOR_LINE_RE.exec(token.content)
      if (anchorMatch?.[1]) {
        const anchorId = anchorMatch[1].toLowerCase()
        explicitAnchors.add(anchorId)
        githubAnchors.add(anchorId)
        const nextToken = tokens[i + 1]
        if (nextToken && nextToken.type === 'heading_open' && (nextToken.tag === 'h2' || nextToken.tag === 'h3')) {
          headingAnchorMap.set(i + 1, anchorId)
          token.content = ''
        }
      }
    }

    // CommonMark では `<a id="..."></a>` は段落トークン (paragraph_open / inline / paragraph_close) になる
    if (token.type === 'paragraph_open') {
      const inlineToken = tokens[i + 1]
      const closeToken = tokens[i + 2]
      if (inlineToken?.type === 'inline' && closeToken?.type === 'paragraph_close') {
        const anchorMatch = EXPLICIT_ANCHOR_LINE_RE.exec(inlineToken.content)
        if (anchorMatch?.[1]) {
          const anchorId = anchorMatch[1].toLowerCase()
          explicitAnchors.add(anchorId)
          githubAnchors.add(anchorId)
          const nextHeading = tokens[i + 3]
          if (nextHeading && nextHeading.type === 'heading_open' && (nextHeading.tag === 'h2' || nextHeading.tag === 'h3')) {
            headingAnchorMap.set(i + 3, anchorId)
            // 見出しへ id を統合し、空の <p><a ...></a></p> を描画しないようにする
            token.hidden = true
            closeToken.hidden = true
            inlineToken.content = ''
            inlineToken.children = []
          }
        }
      }
    }

    // 2. GitHub Alert 形式の blockquote (`> [!NOTE]` 等) をコールアウトへ変換
    if (token.type === 'blockquote_open') {
      const pOpen = tokens[i + 1]
      const inline = tokens[i + 2]
      if (pOpen?.type === 'paragraph_open' && inline?.type === 'inline' && inline.children?.length) {
        const firstLine = inline.content.split('\n')[0] ?? ''
        const calloutMatch = CALLOUT_START_RE.exec(firstLine)
        if (calloutMatch?.[1]) {
          const kindRaw = calloutMatch[1].toLowerCase()
          const kind = kindRaw === 'important' ? 'note' : kindRaw
          token.tag = 'div'
          token.attrSet('class', `docs-callout docs-callout-${kind}`)
          // 対応する blockquote_close を探して div に変更
          let depth = 1
          for (let j = i + 1; j < tokens.length; j++) {
            const inner = tokens[j]
            if (!inner) continue
            if (inner.type === 'blockquote_open') depth++
            if (inner.type === 'blockquote_close') {
              depth--
              if (depth === 0) {
                inner.tag = 'div'
                break
              }
            }
          }
          const titleLabelMap: Record<DocsLocale, Record<string, string>> = {
            ja: { note: '補足', tip: 'ヒント', important: '重要', warning: '注意', caution: '警告' },
            en: { note: 'Note', tip: 'Tip', important: 'Important', warning: 'Warning', caution: 'Caution' }
          }
          const label = titleLabelMap[locale][kindRaw] ?? kindRaw.toUpperCase()
          const restFirstLine = calloutMatch[2]?.trim() ?? ''
          const restLines = inline.content.split('\n').slice(1).join('\n').trim()
          const rebuilt = [restFirstLine, restLines].filter(Boolean).join('\n')
          // タイトル + 残り本文へ置換
          const titleHtml = new TokenCtor('html_inline', '', 0)
          titleHtml.content = `<div class="docs-callout-title">${escapeHtml(label)}</div>`
          const parsedBody = rebuilt ? md.parseInline(rebuilt, {}) : []
          const bodyChildren = parsedBody[0]?.children ?? []
          inline.children = [titleHtml, ...bodyChildren]
          inline.content = rebuilt
        }
      }
    }

    // 3. 見出し ID 付与と目次収集
    if (token.type === 'heading_open' && (token.tag === 'h2' || token.tag === 'h3')) {
      const inlineToken = tokens[i + 1]
      const headingText = inlineToken?.children?.map(child => child.content).join('').trim()
        || inlineToken?.content?.trim()
        || ''
      const explicitId = headingAnchorMap.get(i)
      const ghSlug = githubOnlySlugger.slug(headingText)
      githubAnchors.add(ghSlug)
      const anchorId = slugger.slug(headingText, explicitId)
      token.attrSet('id', anchorId)
      headings.push({
        id: anchorId,
        text: headingText,
        level: token.tag === 'h2' ? 2 : 3
      })
      if (inlineToken?.children) {
        const linkToken = new TokenCtor('html_inline', '', 0)
        linkToken.content = `<a class="docs-anchor-link" href="#${encodeURIComponent(anchorId)}" aria-label="${escapeHtml(headingText)}">#</a>`
        inlineToken.children.push(linkToken)
      }
    }

    // 4. インラインリンクの抽出と内部リンク書き換え
    if (token.type === 'inline' && token.children) {
      for (const child of token.children) {
        if (child.type !== 'link_open') continue
        const href = child.attrGet('href') ?? ''
        if (!href) continue

        if (href.startsWith('#')) {
          const anchor = decodeURIComponent(href.slice(1)).trim()
          links.push({ rawHref: href, kind: 'hash-only', targetAnchor: anchor })
        } else if (/^txun:\/\/docs(\/|$|#)/i.test(href)) {
          const parsed = new URL(href)
          const targetPageId = decodeURIComponent(parsed.pathname).replace(/^\/+|\/+$/g, '').toLowerCase()
          const targetAnchor = parsed.hash ? decodeURIComponent(parsed.hash.slice(1)).trim() : ''
          links.push({
            rawHref: href,
            kind: 'txun-docs',
            targetPageId,
            targetAnchor: targetAnchor || undefined
          })
          child.attrSet('data-doc-page', targetPageId || 'guide/getting-started')
          if (targetAnchor) child.attrSet('data-doc-anchor', targetAnchor)
        } else if (/^https?:\/\//i.test(href)) {
          links.push({ rawHref: href, kind: 'external' })
          child.attrSet('target', '_blank')
          child.attrSet('rel', 'noopener noreferrer')
        } else {
          const resolved = resolveRelativeMdPageId(filePath, localeRootDir, href)
          if (resolved) {
            links.push({
              rawHref: href,
              kind: 'relative-md',
              targetPageId: resolved.pageId,
              targetAnchor: resolved.anchor || undefined,
              targetFilePath: resolved.targetFilePath
            })
            child.attrSet('data-doc-page', resolved.pageId)
            if (resolved.anchor) child.attrSet('data-doc-anchor', resolved.anchor)
            child.attrSet(
              'href',
              `/${locale}/${resolved.pageId}${resolved.anchor ? `#${encodeURIComponent(resolved.anchor)}` : ''}`
            )
          }
        }
      }
    }
  }

  // 5. フェンスコードブロックを Shiki ハイライト + ヘッダー + コピーボタン付き HTML に変換
  md.renderer.rules.fence = (fenceTokens, idx) => {
    const token = fenceTokens[idx]
    if (!token) return ''
    const { lang, title, sample } = parseFenceInfo(token.info)
    const rawCode = token.content.replace(/\n$/, '')
    const blockId = `code-${codeBlocks.length + 1}`
    codeBlocks.push({
      id: blockId,
      lang,
      ...(title ? { title } : {}),
      ...(sample ? { sample } : {}),
      code: rawCode
    })

    const highlighted = highlightCode(highlighter, rawCode, lang)
    const copyLabel = locale === 'ja' ? 'コピー' : 'Copy'
    const ariaCopy = locale === 'ja' ? 'コードをコピー' : 'Copy code'
    const titleSpan = title ? `<span class="docs-code-title">${escapeHtml(title)}</span>` : ''

    return [
      `<div class="docs-code-block" data-code-id="${blockId}">`,
      '  <div class="docs-code-header">',
      `    <div class="docs-code-meta">${titleSpan}<span class="docs-code-lang">${escapeHtml(lang)}</span></div>`,
      `    <button type="button" class="docs-code-copy" data-code-copy="${blockId}" aria-label="${escapeHtml(ariaCopy)}">`,
      `      <span data-copy-label>${escapeHtml(copyLabel)}</span>`,
      '    </button>',
      '  </div>',
      highlighted,
      '</div>'
    ].join('\n')
  }

  const html = md.renderer.render(tokens, md.options, {})
  const sourcePath = path.relative(repoRoot, filePath).replaceAll('\\', '/')

  // 先頭 <h1> 相当の見出しがあれば GitHub アンカー候補にも登録
  const h1Slug = githubSlug(fm.title)
  if (h1Slug) githubAnchors.add(h1Slug)

  const page: DocsPage = {
    id: fm.id,
    locale,
    section: fm.section,
    order: fm.order,
    title: fm.title,
    description: fm.description,
    keywords: fm.keywords ?? [],
    ...(fm.apiGroup ? { apiGroup: fm.apiGroup } : {}),
    html,
    headings,
    codeBlocks,
    sourcePath
  }

  const searchSections = extractSectionsForSearch(body, fm.title, headings)

  return {
    page,
    links,
    searchSections,
    explicitAnchors,
    githubAnchors
  }
}

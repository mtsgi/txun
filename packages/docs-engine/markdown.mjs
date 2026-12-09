import { posix } from 'node:path'
import { Marked } from 'marked'
import hljs from 'highlight.js/lib/common'
import { parse } from 'yaml'
import { isDocsAnchor, isDocsPageId } from './viewer/location.ts'

const marker = /^<a (?:id|name)="([a-z0-9-]+)"><\/a>$/
const categories = new Set(['guide', 'api', 'cookbook'])
const languages = { vue: 'xml', ts: 'typescript', js: 'javascript', sh: 'bash', text: 'plaintext' }
const callouts = new Set(['note', 'tip', 'important', 'warning', 'caution'])
const calloutLabels = { ja: { note: '補足', tip: 'ヒント', important: '重要', warning: '警告', caution: '注意' } }

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;'
  })[char])
}

/** Markdown コードと生成 API の両方に同じハイライトを適用する。 */
export function highlightCode(code, label) {
  const lang = languages[label] ?? label
  if (!hljs.getLanguage(lang)) throw new Error(`Unknown code language: ${label}`)
  return `<pre><code class="hljs">${hljs.highlight(code, { language: lang, ignoreIllegals: true }).value}</code></pre>`
}

function fenceMetadata(info = '') {
  const [label = 'text'] = info.trim().split(/\s+/, 1)
  const title = /(?:^|\s)title="([^"]*)"/.exec(info)?.[1]
  const sample = /(?:^|\s)sample="([a-z0-9-]+)"/.exec(info)?.[1]
  return { label: label || 'text', title, sample }
}

/** 原本から表示用メタデータと本文を読む。 */
export function readMarkdown(path, raw) {
  const match = /^---\r?\n([\s\S]+?)\r?\n---\r?\n/.exec(raw)
  if (!match) throw new Error(`Missing front matter in ${path}`)
  const metadata = parse(match[1])
  const { id, title, description, section: category, order, apiGroup, keywords = [] } = metadata
  if (typeof id !== 'string' || !isDocsPageId(id) || id.split('/')[0] !== category || !categories.has(category)
    || typeof title !== 'string' || !title.trim() || typeof description !== 'string' || !description.trim()
    || !Number.isInteger(order) || !Array.isArray(keywords) || keywords.some(word => typeof word !== 'string')
    || (apiGroup !== undefined && (category !== 'api' || apiGroup !== id.slice(4)))) {
    throw new Error(`Invalid front matter in ${path}`)
  }
  return { id, path, title, description, order, category, keywords, apiGroup, source: raw.slice(match[0].length) }
}

function docsHref(href, page, pages) {
  if (/^(https?:\/\/|mailto:)/i.test(href)) return escapeHtml(href)
  const [path, hash, extra] = href.split('#')
  if (extra !== undefined || (!path && hash === undefined) || (path && !/^(?:[a-z0-9./-]+)\.md$/.test(path))) {
    throw new Error(`Unsupported link ${href} in ${page.id}`)
  }
  const id = path ? posix.normalize(posix.join(posix.dirname(page.path), path)).replace(/\.md$/, '') : page.id
  const target = pages.get(id)
  if (!target || (hash !== undefined && !target.headings.some(heading => heading.id === hash))) {
    throw new Error(`Broken link ${href} in ${page.id}`)
  }
  return `@@TXUN_DOCS_LINK:${id}${hash ? '#' + hash : ''}@@`
}

/** 明示的な GitHub 互換アンカーと、検索用本文を読む。 */
export function tokenizePage(page, api, examples, used = new Set()) {
  const group = page.apiGroup && api[page.apiGroup]
  if (page.apiGroup && !group) throw new Error(`Unknown API group: ${page.apiGroup} in ${page.id}`)
  const headings = []
  const sections = [{ title: '', body: '' }]
  const ids = new Map()
  const tokens = new Marked().lexer(page.source)
  let pending
  let hasTitle = false
  const rendered = /** @type {import('marked').TokensList} */ ([])
  rendered.links = tokens.links
  for (const token of tokens) {
    const anchor = marker.exec(token.raw.trim())?.[1]
    if (anchor) {
      if (pending) throw new Error(`Unexpected anchor in ${page.id}`)
      pending = anchor
      continue
    }
    if (token.type === 'heading') {
      if (token.depth === 1 && !hasTitle && !pending && headings.length === 0) {
        hasTitle = true
        continue
      }
      if (token.depth < 2 || !pending || !isDocsAnchor(pending) || headings.some(heading => heading.id === pending)) {
        throw new Error(`Missing or duplicate anchor for ${token.text} in ${page.id}`)
      }
      ids.set(token, pending)
      const title = token.text.replaceAll('`', '')
      headings.push({ id: pending, title, depth: token.depth })
      sections.push({ anchor: pending, title, body: '' })
      pending = undefined
    } else if (token.type !== 'space') {
      if (pending) throw new Error(`Anchor ${pending} must precede a heading in ${page.id}`)
      sections.at(-1).body += token.raw
      if (token.type === 'code') {
        const { sample } = fenceMetadata(token.lang)
        if (sample) {
          if (token.text.trim() !== examples.get(sample)) throw new Error(`Snippet ${sample} differs from its compiled example in ${page.id}`)
          used.add(sample)
        }
      }
    }
    rendered.push(token)
  }
  if (pending || !headings.length) throw new Error(`Missing headings in ${page.id}`)
  if (group) {
    const reserved = new Set(['api-symbols', ...group.symbols.map(symbol => symbol.anchor)])
    if (headings.some(heading => reserved.has(heading.id))) throw new Error(`API anchor collision in ${page.id}`)
  }
  return { ...page, headings, sections, tokens: rendered, ids }
}

/** リンクを検証し、生成 HTML とコピー用コードを作る。 */
export function renderPage(page, pages, locale) {
  const code = []
  const marked = new Marked({
    renderer: {
      heading(token) {
        const id = page.ids.get(token)
        return `<h${token.depth}${id ? ` id="${id}"` : ''}>${this.parser.parseInline(token.tokens)}</h${token.depth}>`
      },
      html() {
        throw new Error(`Raw HTML is unsupported in ${page.id}`)
      },
      link(token) {
        const href = docsHref(token.href, page, pages)
        const location = /^@@TXUN_DOCS_LINK:(.+)@@$/.exec(href)?.[1]
        const data = location ? ` data-docs-location="${location}"` : ''
        return `<a href="${href}"${data}>${this.parser.parseInline(token.tokens)}</a>`
      },
      image() {
        throw new Error(`Images in ${page.id} require a local display-asset manifest`)
      },
      blockquote(token) {
        const note = /^\[!([A-Z]+)\][ \t]*(?:\n|$)/.exec(token.text)
        const kind = note?.[1]?.toLowerCase()
        if (!kind || !callouts.has(kind)) return false
        const label = calloutLabels[locale]?.[kind] ?? note[1]
        const content = marked.lexer(token.text.slice(note[0].length))
        return `<aside class="docs-callout docs-callout-${kind}"><p class="docs-callout-title">${label}</p>${this.parser.parse(content)}</aside>\n`
      },
      code(token) {
        const { label, title } = fenceMetadata(token.lang)
        const id = code.push(token.text) - 1
        const filename = title ? `<span class="docs-code-title">${escapeHtml(title)}</span>` : ''
        return `<figure class="docs-code-block"><figcaption class="docs-code-header"><span class="docs-code-meta">${filename}<span class="docs-code-lang">${escapeHtml(label)}</span></span><button type="button" class="docs-code-copy" data-docs-copy="${id}"><span data-copy-label>@@TXUN_DOCS_COPY@@</span></button></figcaption>${highlightCode(token.text, label)}</figure>`
      }
    }
  })
  const { id, title, description, category, order, headings, apiGroup } = page
  return { id, title, description, category, order, headings, apiGroup, html: marked.parser(page.tokens), code }
}

/** 日英で同じページと安定アンカーを提供していることを確認する。 */
export function assertPairedPages(ja, en) {
  for (const id of new Set([...ja.keys(), ...en.keys()])) {
    const a = ja.get(id)
    const b = en.get(id)
    if (!a || !b) throw new Error(`Missing translation: ${id}`)
    if (a.order !== b.order || a.apiGroup !== b.apiGroup || a.headings.map(heading => heading.id).join() !== b.headings.map(heading => heading.id).join()) {
      throw new Error(`Translation anchor or order mismatch: ${id}`)
    }
  }
}

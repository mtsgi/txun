import { posix } from 'node:path'
import { Marked } from 'marked'
import hljs from 'highlight.js/lib/common'
import { parse } from 'yaml'
import { isDocsAnchor, isDocsPageId } from './viewer/location.ts'

const marker = /^<a name="([a-z0-9-]+)"><\/a>$/
const categories = new Set(['guide', 'api', 'cookbook'])
const languages = { vue: 'xml', ts: 'typescript', js: 'javascript', sh: 'bash', text: 'plaintext' }

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;'
  })[char])
}

/** 原本から表示用メタデータと本文を読む。 */
export function readMarkdown(path, raw) {
  const id = path.replace(/\.md$/, '')
  if (!isDocsPageId(id) || (id !== 'index' && !categories.has(id.split('/')[0]))) throw new Error(`Invalid page ID: ${id}`)
  const match = /^---\r?\n([\s\S]+?)\r?\n---\r?\n/.exec(raw)
  if (!match) throw new Error(`Missing front matter in ${path}`)
  const { title, description, order } = parse(match[1])
  if (typeof title !== 'string' || !title.trim() || typeof description !== 'string' || !description.trim() || !Number.isInteger(order)) {
    throw new Error(`Invalid front matter in ${path}`)
  }
  return { id, path, title, description, order, category: id === 'index' ? null : id.split('/')[0], source: raw.slice(match[0].length) }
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

/** 明示的な GitHub 互換アンカーと、各見出しの検索用本文を読む。 */
export function tokenizePage(page, api, examples) {
  const expectedApi = page.category === 'api' ? page.id.slice(4) : undefined
  let insertedApi = false
  const source = page.source.replace(/^<!-- docs-api: ([a-z-]+) -->$/gm, (_, key) => {
    const blocks = api.get(key)
    if (insertedApi || key !== expectedApi || !blocks) throw new Error(`Invalid API section: ${key} in ${page.id}`)
    insertedApi = true
    return blocks.map(({ name, sourceLabel, signature }) => `**${name}**\n\n\`\`\`ts ${sourceLabel}\n${signature}\n\`\`\`\n`).join('\n')
  })
  if (expectedApi && !insertedApi) throw new Error(`Missing API section in ${page.id}`)
  const marked = new Marked()
  const tokens = marked.lexer(source)
  const headings = []
  const sections = [{ title: '', body: '', api: '' }]
  const ids = new Map()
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
      headings.push({ id: pending, title: token.text, depth: token.depth })
      sections.push({ anchor: pending, title: token.text, body: '', api: '' })
      pending = undefined
    } else if (token.type !== 'space') {
      if (pending) throw new Error(`Anchor ${pending} must precede a heading in ${page.id}`)
      const section = sections.at(-1)
      section.body += token.raw
      if (token.type === 'code') {
        const sample = /(?:^|\s)sample=([a-z-]+)\s*$/.exec(token.lang ?? '')?.[1]
        if (sample) {
          if (token.text.trimEnd() !== examples.get(sample)) throw new Error(`Snippet ${sample} differs from its compiled example in ${page.id}`)
          examples.used.add(sample)
        }
      }
    }
    rendered.push(token)
  }
  if (pending || !hasTitle || !headings.length) throw new Error(`Missing title or headings in ${page.id}`)
  if (expectedApi) sections.at(-1).api = api.get(expectedApi).map(({ name, signature }) => name + ' ' + signature).join(' ')
  return { ...page, headings, sections, tokens: rendered, ids }
}

/** 変換時にリンクを検証し、信頼できる生成 HTML とコピー用コードを作る。 */
export function renderPage(page, pages) {
  const code = []
  const marked = new Marked({
    renderer: {
      heading(token) {
        return `<h${token.depth} id="${page.ids.get(token)}">${this.parser.parseInline(token.tokens)}</h${token.depth}>`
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
      code(token) {
        const [label = 'text', path = ''] = (token.lang || 'text').split(/\s+/)
        const lang = languages[label] ?? label
        if (!hljs.getLanguage(lang)) throw new Error(`Unknown code language ${label} in ${page.id}`)
        const id = code.push(token.text) - 1
        const highlighted = hljs.highlight(token.text, { language: lang, ignoreIllegals: true }).value
        const caption = [label, path.startsWith('sample=') ? '' : path].filter(Boolean).join(' · ')
        return `<figure class="docs-code"><figcaption><span>${escapeHtml(caption)}</span><button type="button" data-docs-copy="${id}">@@TXUN_DOCS_COPY@@</button></figcaption><pre><code class="hljs">${highlighted}</code></pre></figure>`
      }
    }
  })
  const { id, title, description, category, order, headings } = page
  return { id, title, description, category, order, headings, html: marked.parser(page.tokens), code }
}

/** 日英で同じページと安定アンカーを提供していることを確認する。 */
export function assertPairedPages(ja, en) {
  for (const id of new Set([...ja.keys(), ...en.keys()])) {
    const a = ja.get(id)
    const b = en.get(id)
    if (!a || !b) throw new Error(`Missing translation: ${id}`)
    if (a.order !== b.order || a.headings.map(heading => heading.id).join() !== b.headings.map(heading => heading.id).join()) {
      throw new Error(`Translation anchor or order mismatch: ${id}`)
    }
  }
}

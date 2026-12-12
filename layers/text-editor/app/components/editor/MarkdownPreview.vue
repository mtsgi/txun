<script lang="ts">
import { defineComponent, h, onScopeDispose, shallowReactive, shallowRef, watch } from 'vue'
import type { VNodeChild } from 'vue'
import { marked } from 'marked'
import type { Token, Tokens } from 'marked'
import { classHighlighter, highlightTree } from '@lezer/highlight'
import type { LanguageSupport } from '@codemirror/language'
import { dirnameFsPath, normalizeFsPath } from '#layers/txunos-core/app/utils/filesystem-path'
import type { FileRef } from '#layers/txunos-core/app/utils/filesystem-types'
import { fenceLanguage } from '../../editor/formats'
import { loadLanguage } from '../../editor/languages'
import { markdownLinkKind } from '../../editor/markdown-links'

const alerts = new Set(['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION'])
const imageTypes = new Map([
  ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'],
  ['gif', 'image/gif'], ['webp', 'image/webp'], ['svg', 'image/svg+xml'],
  ['avif', 'image/avif'], ['bmp', 'image/bmp'], ['ico', 'image/x-icon']
])

export default defineComponent({
  props: {
    source: { type: String, required: true },
    file: { type: Object as PropType<FileRef>, default: undefined },
    windowId: { type: String, required: true }
  },
  setup(props) {
    const { t } = useI18n()
    const filesystem = useFileSystem()
    const { dispatchIntent } = useIntent(props.windowId)
    const { notify } = useDesktopNotification()
    const articles = shallowRef<Token[]>([])
    const frontmatter = shallowRef('')
    const languages = shallowReactive(new Map<string, LanguageSupport>())
    const images = shallowReactive(new Map<string, string>())
    const preview = shallowRef<HTMLElement>()
    let generation = 0

    function relative(raw: string): FileRef | undefined {
      if (!props.file || !raw || raw.startsWith('/') || raw.includes('\\') || /^[\w+.-]+:/.test(raw)) return
      try {
        const name = decodeURIComponent(raw.split(/[?#]/, 1)[0] ?? '')
        if (!name || name.startsWith('/') || /[\\:\0]/.test(name)) return
        return { mountId: props.file.mountId, path: normalizeFsPath(dirnameFsPath(props.file.path) + '/' + name) }
      } catch {
        return
      }
    }

    function clearImages() {
      for (const url of images.values()) if (url) URL.revokeObjectURL(url)
      images.clear()
    }

    watch(() => [props.source, props.file] as const, ([source], _, cleanup) => {
      const current = ++generation
      clearImages()
      const front = /^---\n([\s\S]+?)\n---(?:\n|$)/.exec(source)
      frontmatter.value = front?.[1] ?? ''
      articles.value = marked.lexer(front ? source.slice(front[0].length) : source, { gfm: true })
      marked.walkTokens(articles.value, (token) => {
        if (token.type === 'code') {
          const language = fenceLanguage(token.lang ?? '')
          if (language !== 'plain' && !languages.has(language)) {
            void loadLanguage(language).then((loaded) => {
              if (loaded) languages.set(language, loaded)
            }).catch(() => {})
          }
        }
        if (token.type !== 'image' || images.has(token.href)) return
        const image = relative(token.href)
        if (!image) return
        images.set(token.href, '')
        void filesystem.readFileBlob(image).then((blob) => {
          if (generation !== current) return
          const suffix = image.path.split('.').at(-1)?.toLowerCase() ?? ''
          const type = blob.type === '' || blob.type === 'application/octet-stream' ? imageTypes.get(suffix) : blob.type
          if (type && [...imageTypes.values()].includes(type)) {
            images.set(token.href, URL.createObjectURL(blob.type === type ? blob : new Blob([blob], { type })))
          }
        }).catch(() => {})
      })
      cleanup(() => {
        generation++
      })
    }, { immediate: true })
    onScopeDispose(() => {
      generation++
      clearImages()
    })

    async function open(href: string) {
      if (href.startsWith('#')) {
        const name = href.slice(1)
        if (/^[\w-]+$/.test(name)) preview.value?.querySelector('[id="md-' + name + '"]')?.scrollIntoView({ block: 'nearest' })
        return
      }
      const kind = markdownLinkKind(href)
      if (kind === 'blocked') return
      if (kind === 'url') {
        const result = await dispatchIntent({ action: 'open', items: [{ kind: 'url', url: href }] })
        if (result.status === 'no-candidate') notify(t('core.desktop.intent.noCandidate'), { type: 'warning' })
        if (result.status === 'failed') notify(t('core.desktop.intent.failed'), { type: 'error' })
        return
      }
      const file = relative(href)
      if (file) await dispatchIntent({ action: 'open', items: [{ kind: 'file', ref: file }] })
    }

    function code(token: Tokens.Code) {
      const id = fenceLanguage(token.lang ?? '')
      const language = languages.get(id)
      if (!language || token.text.length >= 30_000) return h('pre', h('code', token.text))
      const parts: VNodeChild[] = []
      let cursor = 0
      highlightTree(language.language.parser.parse(token.text), classHighlighter, (start, end, classes) => {
        if (start > cursor) parts.push(token.text.slice(cursor, start))
        parts.push(h('span', { class: classes }, token.text.slice(start, end)))
        cursor = end
      })
      parts.push(token.text.slice(cursor))
      return h('pre', h('code', parts))
    }

    function inline(tokens: Token[] | undefined): VNodeChild[] {
      return tokens?.map(render) ?? []
    }

    function render(token: Token): VNodeChild {
      if (token.type === 'html' || token.type === 'paragraph') {
        const anchor = /^<a (?:id|name)="([a-z0-9-]+)"><\/a>\s*$/i.exec(token.raw)?.[1]
        if (anchor) return h('span', { id: 'md-' + anchor })
      }
      switch (token.type) {
        case 'space': return null
        case 'text': return token.tokens ? inline(token.tokens) : token.text
        case 'escape': return token.text
        case 'paragraph': return h('p', inline(token.tokens))
        case 'heading': return h('h' + token.depth, inline(token.tokens))
        case 'strong': return h('strong', inline(token.tokens))
        case 'em': return h('em', inline(token.tokens))
        case 'del': return h('del', inline(token.tokens))
        case 'codespan': return h('code', token.text)
        case 'br': return h('br')
        case 'hr': return h('hr')
        case 'link': return h('button', { type: 'button', class: 'md-link', onClick: () => open(token.href) }, inline(token.tokens))
        case 'image': {
          const url = images.get(token.href)
          return url ? h('img', { src: url, alt: token.text, title: token.title ?? undefined }) : h('span', { class: 'text-muted' }, token.text)
        }
        case 'html': return null
        case 'code': return code(token as Tokens.Code)
        case 'blockquote': {
          const note = /^\[!([A-Z]+)\][ \t]*(?:\n|$)/.exec(token.text)
          if (!note || !alerts.has(note[1] ?? '')) return h('blockquote', inline(token.tokens))
          return h('aside', { class: 'md-alert' }, [
            h('strong', t('apps.textEditor.alerts.' + note[1])),
            ...inline(marked.lexer(token.text.slice(note[0].length)))
          ])
        }
        case 'list': return h(token.ordered ? 'ol' : 'ul', { start: token.ordered ? token.start : undefined },
          (token.items as Tokens.ListItem[]).map(item => h('li', [
            item.task ? h('input', { type: 'checkbox', disabled: true, checked: item.checked }) : null,
            ...inline(item.tokens.filter(child => child.type !== 'checkbox' && child.type !== 'space'))
          ])))
        case 'table': {
          const table = token as Tokens.Table
          return h('div', { class: 'md-table-scroll' }, [
            h('table', [
              h('thead', [h('tr', table.header.map(cell => h('th', { style: { textAlign: cell.align } }, inline(cell.tokens))))]),
              h('tbody', table.rows.map(row => h('tr', row.map(cell => h('td', { style: { textAlign: cell.align } }, inline(cell.tokens))))))
            ])
          ])
        }
        default: return null
      }
    }

    return () => h('article', { ref: preview, class: 'editor-markdown' }, [
      frontmatter.value ? h('details', [h('summary', t('apps.textEditor.frontmatter')), h('pre', frontmatter.value)]) : null,
      ...inline(articles.value)
    ])
  }
})
</script>

<style>
.editor-markdown { color: var(--ui-text); padding: 1rem; height: 100%; overflow: auto; overflow-wrap: anywhere; }
.editor-markdown :is(h1,h2,h3,h4,h5,h6,p,pre,ul,ol,table,blockquote,aside,details) { margin: .7em 0; }
.editor-markdown h1 { font-size: 1.65em; font-weight: 700; }
.editor-markdown h2 { font-size: 1.35em; font-weight: 650; border-bottom: 1px solid var(--ui-border); }
.editor-markdown :is(h3,h4,h5,h6) { font-size: 1.1em; font-weight: 600; }
.editor-markdown :is(ul,ol) { padding-inline-start: 1.5rem; }
.editor-markdown ul { list-style: disc; }
.editor-markdown ol { list-style: decimal; }
.editor-markdown input[type="checkbox"] { margin-inline-end: .35rem; }
.editor-markdown :is(pre,code) { background: var(--ui-bg-elevated); border-radius: .25rem; }
.editor-markdown code { padding: .1em .2em; }
.editor-markdown pre { overflow: auto; padding: .75rem; }
.editor-markdown pre code { padding: 0; }
.editor-markdown :is(blockquote,.md-alert) { border-inline-start: 3px solid var(--ui-border); padding: .25rem .75rem; }
.editor-markdown .md-alert { border-color: var(--ui-primary); background: var(--ui-bg-elevated); }
.editor-markdown .md-table-scroll { overflow-x: auto; }
.editor-markdown :is(th,td) { border: 1px solid var(--ui-border); padding: .25rem .6rem; }
.editor-markdown .md-link { color: var(--ui-primary); text-decoration: underline; cursor: pointer; }
.editor-markdown img { max-width: 100%; }
.editor-markdown .tok-keyword { color: light-dark(#7031a4, #d3a1fc); font-weight: 600; }
.editor-markdown :is(.tok-string,.tok-string2) { color: light-dark(#116331, #88dda5); }
.editor-markdown .tok-comment { color: var(--ui-text-muted); }
.editor-markdown :is(.tok-number,.tok-bool,.tok-atom) { color: light-dark(#164cac, #a4bfff); }
</style>

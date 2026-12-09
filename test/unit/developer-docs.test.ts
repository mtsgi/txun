import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildDocsSearch, loadDocsSearch } from '../../packages/docs-engine/viewer/search'
import { readDocsIntentUrl } from '../../packages/docs-engine/viewer/location'
import { assertPairedPages, readMarkdown, renderPage, tokenizePage } from '../../packages/docs-engine/markdown.mjs'
import { downloadDocs } from '../../layers/developer-docs/app/offline'
import { prepareDocsShell } from '../../layers/developer-docs/app/shell-cache'

const source = (body: string) => '---\nid: guide/test\nsection: guide\ntitle: Test\ndescription: A page\norder: 1\n---\n\n' + body

describe('Developer Docs generation and search', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('renders stable links, GitHub callouts and highlighted filename-bearing code and rejects unsafe input', () => {
    const page = (body: string) => tokenizePage(readMarkdown('guide/test.md', source(body)), {}, new Map([['guide-sample', 'const answer = 42']]))
    const target = '<a id="example"></a>\n## Example\n\n'
    const valid = page(target + '[Example](#example)\n\n> [!NOTE]\n> **Pay attention.**\n\n```ts title="example.ts" sample="guide-sample"\nconst answer = 42\n```')
    const { html } = renderPage(valid, new Map([[valid.id, valid]]), 'en')
    expect(html).toContain('data-docs-location="guide/test#example"')
    expect(html).toContain('docs-callout-note')
    expect(html).toContain('example.ts')
    expect(html).toContain('hljs-keyword')
    expect(() => page(target + target)).toThrow('duplicate anchor')
    expect(() => page(target + '```ts sample="guide-sample"\nconst answer = 23\n```')).toThrow('differs')
    const broken = page(target + '[Missing](#missing)')
    expect(() => renderPage(broken, new Map([[broken.id, broken]]), 'en')).toThrow('Broken link')
    const injected = page(target + '<script>alert(1)</script>')
    expect(() => renderPage(injected, new Map(), 'en')).toThrow('Raw HTML')
  })

  it('detects missing translations and locale-specific anchor drift', () => {
    const ja = new Map([['api/filesystem', { order: 1, headings: [{ id: 'operations' }] }]])
    const en = new Map([['api/filesystem', { order: 1, headings: [{ id: 'editing' }] }]])
    expect(() => assertPairedPages(ja, new Map())).toThrow('Missing translation')
    expect(() => assertPairedPages(ja, en)).toThrow('anchor or order mismatch')
    expect(() => assertPairedPages(ja, ja)).not.toThrow()
  })

  it('generates full source contracts, stable symbol anchors and bilingual API descriptions', () => {
    const { api } = JSON.parse(readFileSync(new URL('../../packages/docs-engine/dist/bundle.json', import.meta.url), 'utf8'))
    const manager = api['window-manager'].symbols.find((item: { name: string }) => item.name === 'useWindowManager')
    expect(manager.signature).toContain('updateWindowBounds')
    expect(manager.signature).toContain('setLocale')
    expect(manager.signature).not.toContain('ComposableReturn')
    expect(api.components.symbols.find((item: { name: string }) => item.name === 'DesktopEditableContextMenu').signature)
      .toContain('openMenu: (e: MouseEvent, target: HTMLElement) => void')
    const intent = api.intent.symbols.find((item: { name: string }) => item.name === 'useIntent')
    expect(intent).toMatchObject({ anchor: 'useintent', params: [{ name: 'sourceWindowId', description: { ja: expect.any(String), en: expect.any(String) } }] })
    expect(api.intent.symbols.find((item: { name: string }) => item.name === 'IntentRule').signature).toContain('urls?: readonly IntentUrlCondition[]')
  })

  it('ranks an API symbol ahead of mentions and finds Japanese and misspelled terms', () => {
    const search = loadDocsSearch(buildDocsSearch([
      { id: 1, pageId: 'api/filesystem', anchor: 'readtextfile', title: 'ファイルシステム', heading: 'readTextFile', body: '保存されたテキストの読み込み', api: 'readTextFile' },
      { id: 2, pageId: 'guide/ui-ux', title: 'UI', heading: '', body: '表示設定 readTextFile', api: '' }
    ]))
    expect(search('テキスト')[0]).toMatchObject({ pageId: 'api/filesystem', anchor: 'readtextfile' })
    expect(search('readTetFile')[0]).toMatchObject({ pageId: 'api/filesystem', anchor: 'readtextfile' })
    expect(search('readTextFile')[0]).toMatchObject({ pageId: 'api/filesystem', anchor: 'readtextfile' })
  })

  it('rejects noncanonical or unsafe deep links before navigation', () => {
    expect(readDocsIntentUrl('txun://DOCS/api/filesystem#default_mount_id')).toEqual({
      pageId: 'api/filesystem', anchor: 'default_mount_id'
    })
    for (const url of ['https://docs/api/filesystem', 'txun://docs/%2e%2e/files', 'txun://docs/api%2ffiles', 'txun://docs/?q=files', 'txun://docs/api#%ff']) {
      expect(readDocsIntentUrl(url)).toBeUndefined()
    }
  })

  it('rejects interrupted or mismatched downloads and accepts a complete retry', async () => {
    const bundle = JSON.stringify({
      schema: 2,
      commit: 'abc',
      version: '1',
      api: {},
      editions: { ja: { pages: [], search: '{}' }, en: { pages: [], search: '{}' } }
    })
    const digest = createHash('sha256').update(bundle).digest('hex')
    const manifest = { schema: 1 as const, digest, bytes: Buffer.byteLength(bundle) }
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(bundle.slice(0, -1)))
      .mockResolvedValueOnce(new Response(bundle.replace('abc', 'def')))
      .mockResolvedValueOnce(new Response(bundle))
    vi.stubGlobal('fetch', fetch)
    const scope = new URL('https://example.test/txun/')
    const progress = vi.fn()
    await expect(downloadDocs(scope, manifest, progress)).rejects.toThrow('Incomplete')
    await expect(downloadDocs(scope, manifest, progress)).rejects.toThrow('digest')
    await expect(downloadDocs(scope, manifest, progress)).resolves.toMatchObject({ digest, data: { commit: 'abc' } })
    expect(fetch.mock.calls[0]?.[0].pathname).toBe('/txun/developer-docs/' + digest)
  })

  it('reports an unregistered host separately from a shell verification failure', async () => {
    vi.stubGlobal('navigator', {})
    const translations = vi.fn()
    await expect(prepareDocsShell(new URL('https://example.test/txun/'), translations)).resolves.toBe('unavailable')
    expect(translations).not.toHaveBeenCalled()
  })
})

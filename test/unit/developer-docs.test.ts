import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildDocsSearch, loadDocsSearch } from '../../packages/docs-engine/viewer/search'
import { readDocsIntentUrl } from '../../packages/docs-engine/viewer/location'
import { assertPairedPages, readMarkdown, renderPage, tokenizePage } from '../../packages/docs-engine/markdown.mjs'
import { downloadDocs } from '../../layers/developer-docs/app/offline'

const source = (body: string) => '---\ntitle: Test\ndescription: A page\norder: 1\n---\n\n# Test\n\n' + body

describe('Developer Docs generation and search', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('keeps sections addressable and rejects broken or unsafe content', () => {
    const page = (body: string) => tokenizePage(readMarkdown('guide/test.md', source(body)), new Map(), new Map())
    const target = '<a name="example"></a>\n\n## Example\n\n'
    const valid = page(target + '[Example](#example)')
    expect(renderPage(valid, new Map([[valid.id, valid]])).html).toContain('data-docs-location="guide/test#example"')
    expect(() => page(target + target)).toThrow('duplicate anchor')
    const broken = page(target + '[Missing](#missing)')
    expect(() => renderPage(broken, new Map([[broken.id, broken]]))).toThrow('Broken link')
    const injected = page(target + '<script>alert(1)</script>')
    expect(() => renderPage(injected, new Map())).toThrow('Raw HTML')
  })

  it('detects missing translations and locale-specific anchor drift', () => {
    const ja = new Map([['api/filesystem', { order: 1, headings: [{ id: 'operations' }] }]])
    const en = new Map([['api/filesystem', { order: 1, headings: [{ id: 'editing' }] }]])
    expect(() => assertPairedPages(ja, new Map())).toThrow('Missing translation')
    expect(() => assertPairedPages(ja, en)).toThrow('anchor or order mismatch')
    expect(() => assertPairedPages(ja, ja)).not.toThrow()
  })

  it('finds Japanese body text and misspelled API names at their headings', () => {
    const search = loadDocsSearch(buildDocsSearch([
      { id: 1, pageId: 'api/filesystem', anchor: 'operations', title: 'ファイルシステム', heading: '読み書き', body: '保存されたテキストの読み込み', api: 'readTextFile' },
      { id: 2, pageId: 'guide/ui', title: 'UI', heading: '', body: '表示設定', api: '' }
    ]))
    expect(search('テキスト')?.[0]).toMatchObject({ pageId: 'api/filesystem', anchor: 'operations' })
    expect(search('readTetFile')?.[0]).toMatchObject({ pageId: 'api/filesystem', anchor: 'operations' })
  })

  it('rejects noncanonical or unsafe deep links before navigation', () => {
    expect(readDocsIntentUrl('txun://DOCS/api/filesystem#operations')).toEqual({
      pageId: 'api/filesystem', anchor: 'operations'
    })
    for (const url of ['https://docs/api/filesystem', 'txun://docs/%2e%2e/files', 'txun://docs/api%2ffiles', 'txun://docs/?q=files', 'txun://docs/api#%ff']) {
      expect(readDocsIntentUrl(url)).toBeUndefined()
    }
  })

  it('rejects interrupted or mismatched downloads and accepts a complete retry', async () => {
    const bundle = JSON.stringify({
      schema: 1,
      commit: 'abc',
      version: '1',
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
})

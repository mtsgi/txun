import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { buildDocs } from '../../packages/docs-engine/src/build/builder.ts'
import { validateDocs } from '../../packages/docs-engine/src/build/validator.ts'
import { renderMarkdownPage } from '../../packages/docs-engine/src/build/markdown.ts'
import { extractApiBundle } from '../../packages/docs-engine/src/build/api-extractor.ts'
import { searchDocs } from '../../packages/docs-engine/src/runtime/search.ts'
import { buildDocsIntentUrl, buildDocsSitePath, isInternalTxunUrl, parseDocsUrl } from '../../packages/docs-engine/src/runtime/url.ts'
import {
  DocsOfflineSyncManager,
  docsCommittedCacheName
} from '../../packages/docs-engine/src/runtime/offline-sync.ts'
import type { CommittedDocsRecord, DocsMetaStore } from '../../packages/docs-engine/src/runtime/offline-sync.ts'
import type { DocsManifest, DocsSyncProgress } from '../../packages/docs-engine/src/runtime/types.ts'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function createMockCacheStorage() {
  const store = new Map<string, Map<string, Response>>()
  const open = async (name: string): Promise<Cache> => {
    let entries = store.get(name)
    if (!entries) {
      entries = new Map()
      store.set(name, entries)
    }
    const cache = {
      match: async (req: RequestInfo | URL) => {
        const key = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url
        return entries!.get(key)?.clone()
      },
      put: async (req: RequestInfo | URL, res: Response) => {
        const key = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url
        entries!.set(key, res.clone())
      },
      keys: async () => Array.from(entries!.keys(), url => new Request(url))
    } as unknown as Cache
    return cache
  }
  const cachesApi = {
    open,
    has: async (name: string) => store.has(name),
    keys: async () => Array.from(store.keys()),
    delete: async (name: string) => store.delete(name),
    match: async () => undefined
  } as unknown as CacheStorage
  return { cachesApi, store }
}

function createMemoryMetaStore(): DocsMetaStore & { data: Map<string, CommittedDocsRecord> } {
  const data = new Map<string, CommittedDocsRecord>()
  return {
    data,
    async get(scope) {
      return data.get(scope) ?? null
    },
    async set(record) {
      data.set(record.scope, structuredClone(record))
    },
    async delete(scope) {
      data.delete(scope)
    }
  }
}

describe('docs-engine URL utilities', () => {
  it('parses canonical txun://docs URLs with optional locale prefix and anchor', () => {
    expect(parseDocsUrl('txun://docs/guide/setup#installation')).toEqual({
      pageId: 'guide/setup',
      anchor: 'installation'
    })
    expect(parseDocsUrl('txun://docs/')).toEqual({ pageId: '', anchor: '' })
    expect(parseDocsUrl('txun://docs/ja/api/intent#url-patterns')).toEqual({
      pageId: 'api/intent',
      anchor: 'url-patterns',
      locale: 'ja'
    })
    expect(buildDocsIntentUrl('api/intent', 'url-patterns')).toBe('txun://docs/api/intent#url-patterns')
    expect(buildDocsSitePath('en', 'guide/setup', 'installation')).toBe('/en/guide/setup#installation')
    expect(isInternalTxunUrl('txun://docs/guide/setup')).toBe(true)
    expect(isInternalTxunUrl('https://example.com')).toBe(false)
  })

  it('rejects malformed URLs, foreign schemes/hosts, credentials, and traversal paths', () => {
    for (const bad of [
      '',
      'not a url',
      'https://docs/guide/setup',
      'javascript:alert(1)',
      'txun://other/guide/setup',
      'txun://docs:8080/guide/setup',
      'txun://user@docs/guide/setup',
      'txun://docs/../secrets',
      'txun://docs/guide\\setup'
    ]) {
      expect(parseDocsUrl(bad)).toBeUndefined()
    }
  })
})

describe('docs-engine Markdown & API generation', () => {
  it('renders GitHub-compatible anchors, callouts, and Shiki highlighted code with filenames', async () => {
    const md = [
      '---',
      'id: guide/sample',
      'title: サンプル',
      'description: テスト用のページ',
      'section: guide',
      'order: 1',
      '---',
      '',
      '> [!TIP]',
      '> ヒント本文',
      '',
      '<a id="custom-sec"></a>',
      '## カスタム見出し',
      '',
      '```ts title="demo.ts"',
      'const value: number = 42',
      '```',
      '',
      '[設定](./setup.md#installation)'
    ].join('\n')

    const rendered = await renderMarkdownPage({
      rawMarkdown: md,
      filePath: path.join(REPO_ROOT, 'docs/ja/guide/sample.md'),
      repoRoot: REPO_ROOT,
      localeRootDir: path.join(REPO_ROOT, 'docs/ja'),
      locale: 'ja'
    })

    expect(rendered.page.headings).toEqual([{ id: 'custom-sec', text: 'カスタム見出し', level: 2 }])
    expect(rendered.githubAnchors.has('custom-sec')).toBe(true)
    expect(rendered.page.html).toContain('docs-callout-tip')
    expect(rendered.page.html).toContain('demo.ts')
    expect(rendered.page.html).toContain('class="shiki')
    expect(rendered.page.codeBlocks[0]).toMatchObject({ lang: 'ts', title: 'demo.ts', code: 'const value: number = 42' })
    expect(rendered.links[0]).toMatchObject({ kind: 'relative-md', targetPageId: 'guide/setup', targetAnchor: 'installation' })
  })

  it('extracts only explicit public API symbols and rejects missing symbols', async () => {
    const { bundle, errors } = await extractApiBundle({
      repoRoot: REPO_ROOT,
      version: '0.1.0',
      commit: 'test'
    })
    expect(errors).toEqual([])
    const allNames = Object.values(bundle.groups).flatMap(g => g.symbols.map(s => s.name))
    expect(allNames).toContain('useWindowManager')
    expect(allNames).toContain('useFileSystem')
    expect(allNames).toContain('IntentUrlPattern')
    expect(allNames).toContain('DesktopShell')
    // 内部実装関数は公開一覧に含めない
    expect(allNames).not.toContain('openDB')
    expect(allNames).not.toContain('migrateLegacyAssets')

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'txun-api-err-'))
    try {
      const badManifest = path.join(tmpDir, 'manifest.json')
      fs.writeFileSync(badManifest, JSON.stringify({
        groups: [{
          id: 'broken',
          title: { ja: 'x', en: 'x' },
          description: { ja: 'x', en: 'x' },
          symbols: [{ name: 'nonExistentSymbol', kind: 'function', file: 'layers/core/app/utils/intent.ts' }]
        }]
      }))
      const badResult = await extractApiBundle({
        repoRoot: REPO_ROOT,
        manifestPath: badManifest,
        version: '0.1.0',
        commit: 'test'
      })
      expect(badResult.errors.some(e => e.includes('nonExistentSymbol'))).toBe(true)
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  }, 30000)
})

describe('docs-engine validation & full-text search', () => {
  it('validates the repository docs corpus and performs Japanese, fuzzy, and API symbol search', async () => {
    const built = await buildDocs({ repoRoot: REPO_ROOT, writeOutputs: false })
    const report = await validateDocs({ repoRoot: REPO_ROOT, built, checkSamples: false, checkSync: false })
    expect(report.issues).toEqual([])
    expect(report.ok).toBe(true)
    expect(report.stats.pagesJa).toBe(report.stats.pagesEn)
    expect(report.stats.pagesJa).toBeGreaterThanOrEqual(20)

    // API シンボル完全一致検索とアンカー直接移動
    const intentHits = searchDocs(built.searchIndexes.ja, 'useIntent')
    expect(intentHits[0]?.entry.apiSymbol).toBe('useIntent')
    expect(intentHits[0]?.entry.pageId).toBe('api/intent')
    expect(intentHits[0]?.entry.anchor).toBe('useintent')

    // 日本語検索（カタカナ・ひらがな同一視含む）
    const jaFsHits = searchDocs(built.searchIndexes.ja, 'ファイルシステム')
    expect(jaFsHits.some(hit => hit.entry.pageId === 'api/filesystem')).toBe(true)
    const kanaHits = searchDocs(built.searchIndexes.ja, 'うぃんどう')
    expect(kanaHits.some(hit => hit.entry.pageId === 'api/window-manager')).toBe(true)

    // 英語曖昧検索（タイポ許容）
    const fuzzyHits = searchDocs(built.searchIndexes.en, 'useIntnt')
    expect(fuzzyHits.some(hit => hit.entry.apiSymbol === 'useIntent')).toBe(true)
  }, 30000)

  it('detects missing translations, duplicate page IDs, broken links, and broken GitHub anchors', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'txun-docs-validate-'))
    try {
      fs.mkdirSync(path.join(tmpDir, 'docs/ja/guide'), { recursive: true })
      fs.mkdirSync(path.join(tmpDir, 'docs/en/guide'), { recursive: true })
      fs.mkdirSync(path.join(tmpDir, 'docs/api-descriptions'), { recursive: true })
      fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ version: '0.1.0' }))
      fs.writeFileSync(path.join(tmpDir, 'docs/api-manifest.json'), JSON.stringify({ groups: [] }))
      fs.writeFileSync(path.join(tmpDir, 'docs/api-descriptions/ja.json'), '{}')
      fs.writeFileSync(path.join(tmpDir, 'docs/api-descriptions/en.json'), '{}')

      fs.writeFileSync(path.join(tmpDir, 'docs/ja/guide/a.md'), [
        '---',
        'id: guide/a',
        'title: A',
        'description: A desc',
        'section: guide',
        'order: 1',
        '---',
        '[missing](./missing.md) [bad anchor](./b.md#nope) [bad intent](txun://docs/no-page)'
      ].join('\n'))
      fs.writeFileSync(path.join(tmpDir, 'docs/ja/guide/b.md'), [
        '---',
        'id: guide/a',
        'title: Dup',
        'description: Dup desc',
        'section: guide',
        'order: 2',
        '---',
        '## 実在見出し'
      ].join('\n'))
      fs.writeFileSync(path.join(tmpDir, 'docs/en/guide/only-en.md'), [
        '---',
        'id: guide/only-en',
        'title: Only EN',
        'description: Only EN desc',
        'section: guide',
        'order: 1',
        '---',
        'Hello'
      ].join('\n'))

      const result = await validateDocs({ repoRoot: tmpDir, checkSamples: false, checkSync: false })
      expect(result.ok).toBe(false)
      const categories = new Set(result.issues.map(i => i.category))
      expect(categories.has('parity')).toBe(true)
      expect(categories.has('duplicate')).toBe(true)
      expect(categories.has('link')).toBe(true)
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})

describe('DocsOfflineSyncManager', () => {
  function createFixturePayloads(hash: string, titleSuffix: string) {
    const catalog = {
      version: '0.1.0',
      commit: hash.slice(0, 7),
      commitFull: hash,
      generatedAt: '2026-01-01T00:00:00Z',
      contentHash: hash,
      locales: ['ja', 'en'],
      sections: { ja: [], en: [] },
      pagesById: { ja: {}, en: {} }
    }
    const api = { version: '0.1.0', commit: hash.slice(0, 7), contentHash: hash, groups: {} }
    const searchJa = { locale: 'ja', contentHash: hash, entries: [] }
    const searchEn = { locale: 'en', contentHash: hash, entries: [] }
    const pageJa = {
      id: 'guide/unvisited',
      locale: 'ja',
      section: 'guide',
      order: 1,
      title: `未閲覧ページ ${titleSuffix}`,
      description: 'desc',
      keywords: [],
      html: `<p>${titleSuffix}</p>`,
      headings: [],
      codeBlocks: [],
      sourcePath: 'docs/ja/guide/unvisited.md'
    }

    const files = new Map<string, string>([
      [`v/${hash}/catalog.json`, JSON.stringify(catalog)],
      [`v/${hash}/api.json`, JSON.stringify(api)],
      [`v/${hash}/search-ja.json`, JSON.stringify(searchJa)],
      [`v/${hash}/search-en.json`, JSON.stringify(searchEn)],
      [`v/${hash}/pages/ja/guide/unvisited.json`, JSON.stringify(pageJa)]
    ])

    const assets = Array.from(files.entries()).map(([p, body]) => ({
      path: p,
      kind: p.includes('catalog') ? 'catalog' as const : p.includes('api') ? 'api' as const : p.includes('search') ? 'search' as const : 'page' as const,
      bytes: Buffer.byteLength(body, 'utf8'),
      sha256: '0000000000000000'
    }))

    const manifest: DocsManifest = {
      schemaVersion: 1,
      version: '0.1.0',
      commit: hash.slice(0, 7),
      commitFull: hash,
      generatedAt: '2026-01-01T00:00:00Z',
      contentHash: hash,
      locales: ['ja', 'en'],
      totalBytes: assets.reduce((s, a) => s + a.bytes, 0),
      assets
    }
    files.set('manifest.json', JSON.stringify(manifest))
    return { manifest, files }
  }

  it('commits atomically, verifies runtime SW+JS/CSS before offline-ready, and serves unvisited pages offline', async () => {
    const { cachesApi, store } = createMockCacheStorage()
    const metaStore = createMemoryMetaStore()
    const v1 = createFixturePayloads('hash-v1', 'v1')
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const rel = url.replace('https://example.test/txun/developer-docs/', '')
      const body = v1.files.get(rel)
      if (!body) return new Response('not found', { status: 404 })
      return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })
    })

    // 別スコープと OS SW キャッシュが保持されることも同時検証
    await (await cachesApi.open('txunos:%2Ftxun%2F:v2')).put('https://example.test/txun/', new Response('shell'))
    await (await cachesApi.open('txunos-docs:%2F:v:other')).put('https://example.test/other', new Response('other'))
    await (await cachesApi.open('other-app-v1')).put('https://example.test/x', new Response('keep'))

    const events: DocsSyncProgress[] = []
    const manager = new DocsOfflineSyncManager({
      baseURL: '/txun/',
      origin: 'https://example.test',
      fetch: fetchMock as unknown as typeof fetch,
      caches: cachesApi,
      metaStore,
      verifyRuntimeOffline: async () => ({
        swActive: true,
        shellCached: true,
        verifiedAssets: ['https://example.test/txun/_nuxt/entry.js'],
        missingAssets: []
      })
    })

    const done = await manager.sync(p => events.push({ ...p }))
    expect(done.phase).toBe('offline-ready')
    expect(done.offlineReady).toBe(true)
    expect(done.completedAssets).toBe(v1.manifest.assets.length)
    expect(events.some(e => e.phase === 'downloading')).toBe(true)
    expect(events.some(e => e.phase === 'verifying-runtime')).toBe(true)

    // 新規インスタンスでオフライン起動しても未閲覧ページがキャッシュから読める
    const offlineManager = new DocsOfflineSyncManager({
      baseURL: '/txun/',
      origin: 'https://example.test',
      fetch: vi.fn(async () => { throw new Error('offline') }) as unknown as typeof fetch,
      caches: cachesApi,
      metaStore,
      verifyRuntimeOffline: async () => ({
        swActive: true,
        shellCached: true,
        verifiedAssets: ['https://example.test/txun/_nuxt/entry.js'],
        missingAssets: []
      })
    })
    const offlineState = await offlineManager.sync()
    expect(offlineState.isOffline).toBe(true)
    expect(offlineState.offlineReady).toBe(true)
    const page = await offlineManager.loadPage('ja', 'guide/unvisited')
    expect(page?.title).toBe('未閲覧ページ v1')

    // 他キャッシュ・他スコープが無傷であること
    expect(store.has('txunos:%2Ftxun%2F:v2')).toBe(true)
    expect(store.has('txunos-docs:%2F:v:other')).toBe(true)
    expect(store.has('other-app-v1')).toBe(true)
  })

  it('allows online browsing without falsely claiming offline-ready when SW or runtime assets are missing', async () => {
    const { cachesApi } = createMockCacheStorage()
    const metaStore = createMemoryMetaStore()
    const v1 = createFixturePayloads('hash-nosw', 'v1')
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const rel = url.replace('https://example.test/developer-docs/', '')
      const body = v1.files.get(rel)
      return body ? new Response(body, { status: 200 }) : new Response('missing', { status: 404 })
    })

    // Case 1: 独立 Layer ホスト（Service Worker なし）
    const noSwManager = new DocsOfflineSyncManager({
      baseURL: '/',
      origin: 'https://example.test',
      fetch: fetchMock as unknown as typeof fetch,
      caches: cachesApi,
      metaStore,
      verifyRuntimeOffline: async () => ({
        swActive: false,
        shellCached: false,
        verifiedAssets: [],
        missingAssets: [],
        reason: 'no-service-worker'
      })
    })
    const res1 = await noSwManager.sync()
    expect(res1.phase).toBe('online-only')
    expect(res1.offlineReady).toBe(false)
    expect(res1.offlineUnavailableReason).toBe('no-service-worker')
    expect((await noSwManager.loadPage('ja', 'guide/unvisited'))?.title).toBe('未閲覧ページ v1')

    // Case 2: SW はあるが JS/CSS 資産が未保存
    const unverifiedManager = new DocsOfflineSyncManager({
      baseURL: '/',
      origin: 'https://example.test',
      fetch: fetchMock as unknown as typeof fetch,
      caches: cachesApi,
      metaStore,
      verifyRuntimeOffline: async () => ({
        swActive: true,
        shellCached: true,
        verifiedAssets: [],
        missingAssets: ['https://example.test/_nuxt/entry.js'],
        reason: 'runtime-assets-unverified'
      })
    })
    const res2 = await unverifiedManager.sync()
    expect(res2.phase).toBe('online-only')
    expect(res2.offlineReady).toBe(false)
    expect(res2.offlineUnavailableReason).toBe('runtime-assets-unverified')
  })

  it('rolls back incomplete downloads and prevents version mixing during failed or successful updates', async () => {
    const { cachesApi, store } = createMockCacheStorage()
    const metaStore = createMemoryMetaStore()
    const v1 = createFixturePayloads('hash-v1', 'v1')
    const v2 = createFixturePayloads('hash-v2', 'v2')

    // 1. 初回取得途中で失敗（並列ワーカーに遅延があっても後続ワーカーが error を上書きせずキャッシュ残骸なし）
    let failOnPage = true
    const partialFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const rel = url.replace('https://example.test/developer-docs/', '')
      if (failOnPage && rel.includes('unvisited')) {
        return new Response('server error', { status: 500 })
      }
      if (failOnPage && rel !== 'manifest.json') {
        await new Promise(resolve => setTimeout(resolve, 15))
      }
      const body = v1.files.get(rel)
      return body ? new Response(body, { status: 200 }) : new Response('404', { status: 404 })
    })
    const manager = new DocsOfflineSyncManager({
      baseURL: '/',
      origin: 'https://example.test',
      fetch: partialFetch as unknown as typeof fetch,
      caches: cachesApi,
      metaStore,
      verifyRuntimeOffline: async () => ({ swActive: true, shellCached: true, verifiedAssets: ['a.js'], missingAssets: [] })
    })
    const observedPhases: string[] = []
    const failedFirst = await manager.sync((progress) => {
      observedPhases.push(progress.phase)
    })
    expect(failedFirst.phase).toBe('error')
    expect(observedPhases[observedPhases.length - 1]).toBe('error')
    expect(failedFirst.offlineReady).toBe(false)
    expect(await metaStore.get('/')).toBeNull()
    expect(store.size).toBe(0)

    // 2. v1 を正常コミット
    failOnPage = false
    const okV1 = await manager.sync()
    expect(okV1.phase).toBe('offline-ready')
    expect(okV1.activeVersion?.contentHash).toBe('hash-v1')

    // 3. v2 更新途中で失敗 → v1 が無傷で維持されバージョン混在なし
    const failingV2Manager = new DocsOfflineSyncManager({
      baseURL: '/',
      origin: 'https://example.test',
      fetch: vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        const rel = url.replace('https://example.test/developer-docs/', '')
        if (rel.includes('unvisited')) throw new Error('connection reset')
        const body = v2.files.get(rel)
        return body ? new Response(body, { status: 200 }) : new Response('404', { status: 404 })
      }) as unknown as typeof fetch,
      caches: cachesApi,
      metaStore,
      verifyRuntimeOffline: async () => ({ swActive: true, shellCached: true, verifiedAssets: ['a.js'], missingAssets: [] })
    })
    const failedUpdate = await failingV2Manager.sync()
    expect(failedUpdate.phase).toBe('error')
    expect(failedUpdate.activeVersion?.contentHash).toBe('hash-v1')
    expect((await failingV2Manager.loadPage('ja', 'guide/unvisited'))?.title).toBe('未閲覧ページ v1')
    expect(store.has(docsCommittedCacheName('/', 'hash-v2'))).toBe(false)
    expect(store.has(docsCommittedCacheName('/', 'hash-v1'))).toBe(true)

    // 4. v2 更新成功 → v2 に切り替わり旧 v1 キャッシュが削除される
    const okV2Manager = new DocsOfflineSyncManager({
      baseURL: '/',
      origin: 'https://example.test',
      fetch: vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        const rel = url.replace('https://example.test/developer-docs/', '')
        const body = v2.files.get(rel)
        return body ? new Response(body, { status: 200 }) : new Response('404', { status: 404 })
      }) as unknown as typeof fetch,
      caches: cachesApi,
      metaStore,
      verifyRuntimeOffline: async () => ({ swActive: true, shellCached: true, verifiedAssets: ['a.js'], missingAssets: [] })
    })
    const doneV2 = await okV2Manager.sync()
    expect(doneV2.phase).toBe('offline-ready')
    expect(doneV2.activeVersion?.contentHash).toBe('hash-v2')
    expect((await okV2Manager.loadPage('ja', 'guide/unvisited'))?.title).toBe('未閲覧ページ v2')
    expect(store.has(docsCommittedCacheName('/', 'hash-v1'))).toBe(false)
    expect(store.has(docsCommittedCacheName('/', 'hash-v2'))).toBe(true)
  })
})

describe('Workspace publish safety & version preservation', () => {
  it('keeps docs-engine and docs-site private and preserves existing layer package versions', () => {
    const enginePkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'packages/docs-engine/package.json'), 'utf8'))
    const sitePkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'sites/docs/package.json'), 'utf8'))
    const layerPkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'layers/developer-docs/package.json'), 'utf8'))
    const corePkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'layers/core/package.json'), 'utf8'))
    const terminalPkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'layers/terminal/package.json'), 'utf8'))
    const publishScript = fs.readFileSync(path.join(REPO_ROOT, 'scripts/publish-workspaces.mjs'), 'utf8')

    expect(enginePkg.private).toBe(true)
    expect(sitePkg.private).toBe(true)
    expect(publishScript).not.toContain('docs-engine')
    expect(publishScript).not.toContain('docs-site')
    expect(layerPkg.dependencies).toBeUndefined()
    expect(layerPkg.files).toEqual(expect.arrayContaining(['app', 'i18n', 'public', 'nuxt.config.ts']))
    expect(corePkg.version).toBe('1.0.0')
    expect(terminalPkg.version).toBe('1.0.1')
  })
})

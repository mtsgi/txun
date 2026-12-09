import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type {
  DocsApiBundle,
  DocsCatalog,
  DocsLocale,
  DocsManifest,
  DocsManifestAsset,
  DocsNavSection,
  DocsPage,
  DocsPageSummary,
  DocsSearchIndex,
  DocsSectionId
} from '../runtime/types.ts'
import { extractApiBundle } from './api-extractor.ts'
import { getDocsHighlighter, renderMarkdownPage } from './markdown.ts'
import type { RenderedMarkdownResult } from './markdown.ts'
import { buildSearchIndex } from './search-indexer.ts'

const LOCALES: readonly DocsLocale[] = ['ja', 'en']
const SECTION_ORDER: readonly DocsSectionId[] = ['guide', 'api', 'cookbook']

/** ビルド全体のメモリ内成果物。 */
export interface BuiltDocsOutput {
  manifest: DocsManifest
  catalog: DocsCatalog
  apiBundle: DocsApiBundle
  searchIndexes: Record<DocsLocale, DocsSearchIndex>
  renderedByLocale: Record<DocsLocale, RenderedMarkdownResult[]>
  pagesByLocale: Record<DocsLocale, DocsPage[]>
  apiErrors: string[]
}

/** ビルド実行オプション。 */
export interface BuildDocsOptions {
  repoRoot: string
  writeOutputs?: boolean
  siteUrl?: string
}

function walkMarkdownFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  const files: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...walkMarkdownFiles(full))
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(full)
    }
  }
  return files.sort()
}

function readGitInfo(repoRoot: string): { commit: string, commitFull: string, generatedAt: string } {
  const runGit = (args: string[]): string => {
    try {
      return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    } catch {
      return ''
    }
  }
  const commit = runGit(['rev-parse', '--short', 'HEAD']) || 'unknown'
  const commitFull = runGit(['rev-parse', 'HEAD']) || 'unknown'
  const generatedAt = runGit(['log', '-1', '--format=%cI']) || new Date().toISOString()
  return { commit, commitFull, generatedAt }
}

function readRootVersion(repoRoot: string): string {
  const pkgPath = path.join(repoRoot, 'package.json')
  if (!fs.existsSync(pkgPath)) return '0.1.0'
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string }
  return pkg.version ?? '0.1.0'
}

function sha256Hex(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex')
}

function toSummary(page: DocsPage): DocsPageSummary {
  return {
    id: page.id,
    section: page.section,
    order: page.order,
    title: page.title,
    description: page.description,
    keywords: page.keywords,
    ...(page.apiGroup ? { apiGroup: page.apiGroup } : {})
  }
}

function buildNavSections(pages: readonly DocsPage[]): DocsNavSection[] {
  return SECTION_ORDER.map(sectionId => ({
    id: sectionId,
    pages: pages
      .filter(page => page.section === sectionId)
      .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
      .map(toSummary)
  })).filter(section => section.pages.length > 0)
}

function ensureDir(dirPath: string): void {
  fs.mkdirSync(dirPath, { recursive: true })
}

function writeFileEnsureDir(filePath: string, content: string): void {
  ensureDir(path.dirname(filePath))
  fs.writeFileSync(filePath, content, 'utf8')
}

function copyDirRecursive(srcDir: string, destDir: string): void {
  ensureDir(destDir)
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name)
    const dest = path.join(destDir, entry.name)
    if (entry.isDirectory()) {
      copyDirRecursive(src, dest)
    } else if (entry.isFile()) {
      fs.copyFileSync(src, dest)
    }
  }
}

function buildSitemapXml(siteUrl: string, routes: readonly string[]): string {
  const normalizedBase = siteUrl.replace(/\/+$/, '')
  const urls = routes
    .filter(route => route !== '/404.html')
    .map(route => `  <url><loc>${normalizedBase}${route}</loc></url>`)
    .join('\n')
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    urls,
    '</urlset>',
    ''
  ].join('\n')
}

/**
 * `docs/ja/`・`docs/en/`・`docs/api-manifest.json`・`layers/core/app/` から
 * OS 内アプリと外部サイトで共通利用するビルド済みドキュメント一式を生成する。
 */
export async function buildDocs(options: BuildDocsOptions): Promise<BuiltDocsOutput> {
  const { repoRoot, writeOutputs = true } = options
  const version = readRootVersion(repoRoot)
  const { commit, commitFull, generatedAt } = readGitInfo(repoRoot)
  const highlighter = await getDocsHighlighter()

  // 1. TypeScript / TSDoc / Vue SFC から公開 API データを抽出
  const { bundle: rawApiBundle, errors: apiErrors } = await extractApiBundle({
    repoRoot,
    version,
    commit,
    highlighter
  })

  // 2. 日英 Markdown 原本をビルド時レンダリング
  const renderedByLocale: Record<DocsLocale, RenderedMarkdownResult[]> = { ja: [], en: [] }
  const pagesByLocale: Record<DocsLocale, DocsPage[]> = { ja: [], en: [] }

  for (const locale of LOCALES) {
    const localeRootDir = path.join(repoRoot, 'docs', locale)
    const mdFiles = walkMarkdownFiles(localeRootDir)
    for (const filePath of mdFiles) {
      const rawMarkdown = fs.readFileSync(filePath, 'utf8')
      const rendered = await renderMarkdownPage({
        rawMarkdown,
        filePath,
        repoRoot,
        localeRootDir,
        locale,
        highlighter
      })
      renderedByLocale[locale].push(rendered)
      pagesByLocale[locale].push(rendered.page)
    }
    pagesByLocale[locale].sort((a, b) => a.section.localeCompare(b.section) || a.order - b.order || a.id.localeCompare(b.id))
  }

  // 3. 決定論的な contentHash を計算（タイムスタンプ・Git コミットに依存しない）
  const hashInput = JSON.stringify({
    version,
    apiGroups: rawApiBundle.groups,
    pages: {
      ja: pagesByLocale.ja,
      en: pagesByLocale.en
    }
  })
  const contentHash = sha256Hex(hashInput).slice(0, 12)

  const apiBundle: DocsApiBundle = {
    ...rawApiBundle,
    contentHash
  }

  const catalog: DocsCatalog = {
    version,
    commit,
    commitFull,
    generatedAt,
    contentHash,
    locales: [...LOCALES],
    sections: {
      ja: buildNavSections(pagesByLocale.ja),
      en: buildNavSections(pagesByLocale.en)
    },
    pagesById: {
      ja: Object.fromEntries(pagesByLocale.ja.map(p => [p.id, toSummary(p)])),
      en: Object.fromEntries(pagesByLocale.en.map(p => [p.id, toSummary(p)]))
    }
  }

  const searchIndexes: Record<DocsLocale, DocsSearchIndex> = {
    ja: buildSearchIndex({
      locale: 'ja',
      contentHash,
      renderedPages: renderedByLocale.ja,
      apiBundle
    }),
    en: buildSearchIndex({
      locale: 'en',
      contentHash,
      renderedPages: renderedByLocale.en,
      apiBundle
    })
  }

  // 4. バージョン付きアセット一覧・マニフェスト構築
  const versionDirPrefix = `v/${contentHash}`
  const assetFiles = new Map<string, { content: string, meta: Omit<DocsManifestAsset, 'bytes' | 'sha256'> }>()

  assetFiles.set(`${versionDirPrefix}/catalog.json`, {
    content: JSON.stringify(catalog),
    meta: { path: `${versionDirPrefix}/catalog.json`, kind: 'catalog' }
  })
  assetFiles.set(`${versionDirPrefix}/api.json`, {
    content: JSON.stringify(apiBundle),
    meta: { path: `${versionDirPrefix}/api.json`, kind: 'api' }
  })

  for (const locale of LOCALES) {
    const searchPath = `${versionDirPrefix}/search-${locale}.json`
    assetFiles.set(searchPath, {
      content: JSON.stringify(searchIndexes[locale]),
      meta: { path: searchPath, kind: 'search', locale }
    })
    for (const page of pagesByLocale[locale]) {
      const pagePath = `${versionDirPrefix}/pages/${locale}/${page.id}.json`
      assetFiles.set(pagePath, {
        content: JSON.stringify(page),
        meta: { path: pagePath, kind: 'page', locale, pageId: page.id }
      })
    }
  }

  const manifestAssets: DocsManifestAsset[] = []
  let totalBytes = 0
  for (const [, entry] of assetFiles) {
    const bytes = Buffer.byteLength(entry.content, 'utf8')
    totalBytes += bytes
    manifestAssets.push({
      ...entry.meta,
      bytes,
      sha256: sha256Hex(entry.content).slice(0, 16)
    })
  }

  const manifest: DocsManifest = {
    schemaVersion: 1,
    version,
    commit,
    commitFull,
    generatedAt,
    contentHash,
    locales: [...LOCALES],
    totalBytes,
    assets: manifestAssets
  }

  if (writeOutputs) {
    // A. layers/developer-docs/public/developer-docs/ へ出力（旧生成物をクリア）
    const layerDataDir = path.join(repoRoot, 'layers/developer-docs/public/developer-docs')
    fs.rmSync(layerDataDir, { recursive: true, force: true })
    ensureDir(layerDataDir)
    writeFileEnsureDir(path.join(layerDataDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    for (const [relPath, entry] of assetFiles) {
      writeFileEnsureDir(path.join(layerDataDir, relPath), entry.content)
    }

    // B. packages/docs-engine/src/runtime/ を layers/developer-docs/app/generated/engine/ へ同期
    const runtimeSrcDir = path.join(repoRoot, 'packages/docs-engine/src/runtime')
    const layerRuntimeDir = path.join(repoRoot, 'layers/developer-docs/app/generated/engine')
    fs.rmSync(layerRuntimeDir, { recursive: true, force: true })
    copyDirRecursive(runtimeSrcDir, layerRuntimeDir)

    // C. sites/docs/.generated/docs-data/（SSG 静的プリレンダリング用）および public/docs-data/（クライアント検索用）
    const siteGenDir = path.join(repoRoot, 'sites/docs/.generated/docs-data')
    const sitePublicDataDir = path.join(repoRoot, 'sites/docs/public/docs-data')
    fs.rmSync(siteGenDir, { recursive: true, force: true })
    fs.rmSync(sitePublicDataDir, { recursive: true, force: true })
    ensureDir(siteGenDir)
    ensureDir(sitePublicDataDir)

    const prerenderRoutes: string[] = ['/', '/ja', '/en', '/404.html']
    for (const locale of LOCALES) {
      for (const page of pagesByLocale[locale]) {
        prerenderRoutes.push(`/${locale}/${page.id}`)
      }
    }

    writeFileEnsureDir(path.join(siteGenDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    writeFileEnsureDir(path.join(siteGenDir, 'catalog.json'), JSON.stringify(catalog))
    writeFileEnsureDir(path.join(siteGenDir, 'api.json'), JSON.stringify(apiBundle))
    writeFileEnsureDir(path.join(siteGenDir, 'pages-ja.json'), JSON.stringify(Object.fromEntries(pagesByLocale.ja.map(p => [p.id, p]))))
    writeFileEnsureDir(path.join(siteGenDir, 'pages-en.json'), JSON.stringify(Object.fromEntries(pagesByLocale.en.map(p => [p.id, p]))))
    writeFileEnsureDir(path.join(siteGenDir, 'routes.json'), JSON.stringify(prerenderRoutes, null, 2) + '\n')

    writeFileEnsureDir(path.join(sitePublicDataDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    writeFileEnsureDir(path.join(sitePublicDataDir, 'search-ja.json'), JSON.stringify(searchIndexes.ja))
    writeFileEnsureDir(path.join(sitePublicDataDir, 'search-en.json'), JSON.stringify(searchIndexes.en))

    const siteUrl = options.siteUrl ?? process.env.NUXT_PUBLIC_DOCS_SITE_URL ?? 'https://txun-docs.pages.dev'
    writeFileEnsureDir(path.join(repoRoot, 'sites/docs/public/sitemap.xml'), buildSitemapXml(siteUrl, prerenderRoutes))
  }

  return {
    manifest,
    catalog,
    apiBundle,
    searchIndexes,
    renderedByLocale,
    pagesByLocale,
    apiErrors
  }
}

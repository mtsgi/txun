import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateApi } from './api.mjs'
import { assertPairedPages, readMarkdown, renderPage, tokenizePage } from './markdown.mjs'
import { docsSitePath } from './viewer/navigation.ts'
import { buildDocsSearch } from './viewer/search.ts'

const engine = dirname(fileURLToPath(import.meta.url))
const root = resolve(engine, '../..')
const locales = ['ja', 'en']
const check = process.argv.includes('--check')
const layer = resolve(root, 'layers/developer-docs/generated')
const publicDir = join(layer, 'public')
const dist = join(engine, 'dist')
const sourceDir = join(engine, 'viewer')
const sampleDir = join(root, 'docs/examples')
const api = generateApi(root)
const samples = new Map()

for (const name of readdirSync(sampleDir).filter(path => /\.(ts|vue)$/.test(path))) {
  const raw = readFileSync(join(sampleDir, name), 'utf8')
  const pattern = name.endsWith('.vue')
    ? /^<!-- #region ([a-z0-9-]+) -->\r?\n([\s\S]+?)^<!-- #endregion \1 -->$/gm
    : /^\s*\/\/ #region ([a-z0-9-]+)\r?\n([\s\S]+?)^\s*\/\/ #endregion \1[ \t]*$/gm
  const regions = [...raw.matchAll(pattern)]
  const snippets = regions.length ? regions.map(([, id, text]) => [id, text]) : [[name.replace(/\.[^.]+$/, ''), raw]]
  for (const [id, snippet] of snippets) {
    if (samples.has(id)) throw new Error(`Duplicate sample: ${id}`)
    samples.set(id, snippet.trim())
  }
}

function sourcePages(locale) {
  const dir = join(root, 'docs', locale)
  const pages = new Map()
  const used = new Set()
  for (const path of readdirSync(dir, { recursive: true }).filter(path => path.endsWith('.md')).sort()) {
    const metadata = readMarkdown(path, readFileSync(join(dir, path), 'utf8'))
    if (pages.has(metadata.id)) throw new Error(`Duplicate page ID: ${locale}/${metadata.id}`)
    pages.set(metadata.id, tokenizePage(metadata, api, samples, used))
  }
  for (const page of pages.values()) {
    if (page.path !== page.id + '.md') throw new Error(`Page ID differs from source path: ${locale}/${page.path}`)
  }
  if (!pages.has('guide/getting-started')) throw new Error(`Missing ${locale} entry page`)
  for (const id of samples.keys()) {
    if (!used.has(id)) throw new Error(`Unreferenced compiled example in ${locale}: ${id}`)
  }
  return pages
}

const [ja, en] = locales.map(sourcePages)
assertPairedPages(ja, en)
for (const key of Object.keys(api)) {
  if (ja.get('api/' + key)?.apiGroup !== key) throw new Error(`Missing API page: ${key}`)
}

const categories = ['guide', 'api', 'cookbook']
const editions = Object.fromEntries([ja, en].map((map, index) => {
  const locale = locales[index]
  const pages = [...map.values()].sort((a, b) => categories.indexOf(a.category) - categories.indexOf(b.category) || a.order - b.order || a.id.localeCompare(b.id))
  const records = pages.flatMap((page) => {
    const base = { pageId: page.id, title: page.title, section: page.category }
    const headings = page.sections.map(section => ({
      ...base, anchor: section.anchor, heading: section.title, body: section.body,
      keywords: section.anchor ? '' : [page.description, ...page.keywords].join(' '), api: ''
    }))
    const symbols = (api[page.apiGroup]?.symbols ?? []).map(symbol => ({
      ...base, anchor: symbol.anchor, heading: symbol.name,
      api: symbol.name, apiKind: symbol.kind,
      body: [symbol.summary[locale], ...symbol.members.map(member => member.name + ' ' + member.description[locale])].join(' ')
    }))
    return [...headings, ...symbols]
  }).map((record, id) => ({ id, ...record }))
  return [locale, { pages: pages.map(page => renderPage(page, map, locale)), search: buildDocsSearch(records) }]
}))

const commit = process.env.CF_PAGES_COMMIT_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const bundle = JSON.stringify({ schema: 2, commit, version, editions, api })
const digest = createHash('sha256').update(bundle).digest('hex')
const manifest = JSON.stringify({ schema: 1, digest, bytes: Buffer.byteLength(bundle) })
const routes = ['/']
for (const [locale, edition] of Object.entries(editions)) {
  routes.push(docsSitePath(locale))
  for (const page of edition.pages) routes.push(docsSitePath(locale, page.id))
}

const sourceUrl = new URL(process.env.NUXT_PUBLIC_DOCS_SITE_URL || process.env.CF_PAGES_URL || 'http://localhost:3000')
if (sourceUrl.protocol !== 'https:' && sourceUrl.protocol !== 'http:') throw new Error('Invalid Developer Docs site origin')
const origin = sourceUrl.origin
const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...routes.map(path => `  <url><loc>${origin}${path}</loc></url>`),
  '</urlset>'
].join('\n') + '\n'

function output(path, value) {
  if (check) {
    if (readFileSync(path, 'utf8') !== value) throw new Error(`Stale generated file: ${path}`)
  } else {
    mkdirSync(dirname(path), { recursive: true })
    const temporary = `${path}.${process.pid}.tmp`
    writeFileSync(temporary, value)
    renameSync(temporary, path)
  }
}

const viewerDir = join(layer, 'viewer')
const viewerFiles = new Set(readdirSync(sourceDir, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile()).map(entry => join(entry.parentPath.slice(sourceDir.length), entry.name)))
for (const name of viewerFiles) output(join(viewerDir, name), readFileSync(join(sourceDir, name), 'utf8'))
for (const name of readdirSync(viewerDir, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile()).map(entry => join(entry.parentPath.slice(viewerDir.length), entry.name))) {
  if (viewerFiles.has(name)) continue
  if (check) throw new Error(`Unexpected generated viewer file: ${name}`)
  rmSync(join(viewerDir, name))
}
output(join(publicDir, digest), bundle)
output(join(publicDir, 'manifest'), manifest)
if (!check) {
  for (const name of readdirSync(publicDir)) {
    if (/^[a-f0-9]{64}$/.test(name) && name !== digest) rmSync(join(publicDir, name), { force: true })
  }
}
output(join(dist, 'bundle.json'), bundle)
output(join(dist, 'routes.json'), JSON.stringify(routes))
output(join(dist, 'origin.json'), JSON.stringify(origin))
output(join(dist, 'site-public/sitemap.xml'), sitemap)
output(join(dist, 'site-public/robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`)
console.log(`Developer Docs: ${ja.size} pages × ${locales.length} locales, ${Object.values(api).reduce((size, group) => size + group.symbols.length, 0)} API symbols (${digest.slice(0, 12)})`)
const siteEditions = Object.fromEntries(locales.map(locale => [locale, { pages: editions[locale].pages }]))
output(join(dist, 'site-bundle.json'), JSON.stringify({ schema: 2, commit, version, editions: siteEditions, api, digest }))
const searchDir = join(dist, 'site-public/docs-data')
for (const locale of locales) output(join(searchDir, `search-${locale}-${digest}.json`), editions[locale].search)
if (!check) {
  for (const name of readdirSync(searchDir)) {
    if (!name.endsWith(`-${digest}.json`)) rmSync(join(searchDir, name))
  }
}

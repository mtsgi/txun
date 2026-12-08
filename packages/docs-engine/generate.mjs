import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateApi } from './api.mjs'
import { assertPairedPages, readMarkdown, renderPage, tokenizePage } from './markdown.mjs'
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
samples.used = new Set()

for (const name of readdirSync(sampleDir).filter(path => /\.(ts|vue)$/.test(path))) {
  const raw = readFileSync(join(sampleDir, name), 'utf8')
  for (const [, id, snippet] of raw.matchAll(/^\s*\/\/ docs:start ([a-z-]+)\r?\n([\s\S]+?)^\s*\/\/ docs:end\b/gm)) {
    if (samples.has(id)) throw new Error(`Duplicate sample: ${id}`)
    samples.set(id, snippet.trimEnd())
  }
}

function sourcePages(locale) {
  const dir = join(root, 'docs', locale)
  const pages = new Map()
  for (const path of readdirSync(dir, { recursive: true }).filter(path => path.endsWith('.md')).sort()) {
    const metadata = readMarkdown(path, readFileSync(join(dir, path), 'utf8'))
    if (pages.has(metadata.id)) throw new Error(`Duplicate page ID: ${locale}/${metadata.id}`)
    pages.set(metadata.id, tokenizePage(metadata, api, samples))
  }
  if (!pages.has('index')) throw new Error(`Missing ${locale} home page`)
  return pages
}

const [ja, en] = locales.map(sourcePages)
assertPairedPages(ja, en)
for (const key of api.keys()) {
  if (!ja.has('api/' + key)) throw new Error(`Missing API page: ${key}`)
}
for (const key of samples.keys()) {
  if (!samples.used.has(key)) throw new Error(`Unreferenced compiled example: ${key}`)
}

const editions = Object.fromEntries([ja, en].map((map, index) => {
  const pages = [...map.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  const records = pages.flatMap(page => page.sections.map(section => ({
    pageId: page.id,
    anchor: section.anchor,
    title: page.title,
    heading: section.title,
    body: section.body,
    api: section.api
  }))).map((record, id) => ({ id, ...record }))
  return [locales[index], { pages: pages.map(page => renderPage(page, map)), search: buildDocsSearch(records) }]
}))

const commit = process.env.CF_PAGES_COMMIT_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const bundle = JSON.stringify({ schema: 1, commit, version, editions })
const digest = createHash('sha256').update(bundle).digest('hex')
const manifest = JSON.stringify({ schema: 1, digest, bytes: Buffer.byteLength(bundle) })
const routes = ['/']
for (const [locale, edition] of Object.entries(editions)) {
  for (const page of edition.pages) routes.push(page.id === 'index' ? `/${locale}/` : `/${locale}/${page.id}/`)
}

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

for (const name of readdirSync(sourceDir)) {
  output(join(layer, 'viewer', name), readFileSync(join(sourceDir, name), 'utf8'))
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
console.log(`Developer Docs: ${ja.size} pages × ${locales.length} locales (${digest.slice(0, 12)})`)

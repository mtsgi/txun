import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { docsSitePath } from './viewer/navigation.ts'

const dist = fileURLToPath(new URL('../../sites/docs/.output/public/', import.meta.url))
const generated = name => readFileSync(new URL(`./dist/${name}`, import.meta.url), 'utf8')
const bundle = JSON.parse(generated('bundle.json'))
const site = JSON.parse(generated('site-bundle.json'))
const origin = JSON.parse(generated('origin.json'))

function checkRoute(route, locale) {
  const file = join(dist, route, 'index.html')
  const html = readFileSync(file, 'utf8')
  if (!new RegExp(`<html\\b[^>]*\\slang="${locale}"`).test(html)
    || !html.includes(`rel="canonical" href="${origin}${route}"`)
    || !html.includes('name="description"')
    || !html.includes('property="og:title"')
    || !html.includes('hreflang="ja"')
    || !html.includes('hreflang="en"')) {
    throw new Error(`Missing rendered content or SEO in ${file}`)
  }
  return html
}

checkRoute('/', 'ja')
for (const [locale, { pages, search }] of Object.entries(bundle.editions)) {
  checkRoute(docsSitePath(locale), locale)
  for (const page of pages) {
    const route = docsSitePath(locale, page.id)
    const html = checkRoute(route, locale)
    if (!html.includes(bundle.commit.slice(0, 12))) throw new Error(`Missing source revision in ${route}`)
    const symbols = page.apiGroup ? ['api-symbols', ...bundle.api[page.apiGroup].symbols.map(symbol => symbol.anchor)] : []
    for (const anchor of [...page.headings.map(heading => heading.id), ...symbols]) {
      if (!html.includes(`id="${anchor}"`)) throw new Error(`Missing static heading ${route}#${anchor}`)
    }
  }
  const path = join(dist, 'docs-data', `search-${locale}-${site.digest}.json`)
  if (readFileSync(path, 'utf8') !== search) throw new Error(`Unexpected search data for ${locale}`)
}
for (const asset of ['sitemap.xml', 'robots.txt']) {
  if (readFileSync(join(dist, asset), 'utf8') !== generated(`site-public/${asset}`)) throw new Error(`Stale ${asset}`)
}
if (!existsSync(join(dist, '404.html')) || !existsSync(join(dist, '_headers')) || existsSync(join(dist, 'sw.js'))) {
  throw new Error('Unexpected static site routing or worker artifacts')
}
console.log('Developer Docs static pages, API anchors, SEO, sitemap and Cloudflare assets verified')

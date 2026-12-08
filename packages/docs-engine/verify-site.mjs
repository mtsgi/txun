import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const dist = fileURLToPath(new URL('../../sites/docs/.output/public/', import.meta.url))
const bundle = JSON.parse(readFileSync(new URL('./dist/bundle.json', import.meta.url), 'utf8'))

for (const [locale, { pages }] of Object.entries(bundle.editions)) {
  for (const page of pages) {
    const route = page.id === 'index' ? locale : `${locale}/${page.id}`
    const file = join(dist, route, 'index.html')
    const html = readFileSync(file, 'utf8')
    if (!new RegExp(`<html\\b[^>]*\\slang="${locale}"`).test(html)
      || !html.includes('rel="canonical"')
      || !html.includes('name="description"')
      || !html.includes(`href="/${locale}/`)
      || !html.includes(bundle.commit.slice(0, 12))) {
      throw new Error(`Missing rendered content or SEO in ${file}`)
    }
    for (const heading of page.headings) {
      if (!html.includes(`id="${heading.id}"`)) throw new Error(`Missing static heading ${route}#${heading.id}`)
    }
  }
}
if (!existsSync(join(dist, '404.html')) || existsSync(join(dist, 'sw.js'))) {
  throw new Error('Unexpected static site routing or worker artifacts')
}
console.log('Developer Docs static routes, headings, SEO and deployment artifacts verified')

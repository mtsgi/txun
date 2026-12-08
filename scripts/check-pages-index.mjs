import { readFileSync } from 'node:fs'

const filePath = process.argv[2]
if (!filePath) {
  console.error('Usage: node scripts/check-pages-index.mjs <index.html>')
  process.exit(1)
}

try {
  const html = readFileSync(filePath, 'utf8')
  const payloadCount = html.match(/\sid\s*=\s*(?:"__NUXT_DATA__"|'__NUXT_DATA__')/g)?.length ?? 0
  if (payloadCount !== 1) {
    throw new Error(`Expected one __NUXT_DATA__ element, found ${payloadCount}`)
  }

  const closingTag = /<\/html\s*>/i.exec(html)
  if (!closingTag) {
    throw new Error('Missing </html> closing tag')
  }
  if (html.slice(closingTag.index + closingTag[0].length).trim()) {
    throw new Error('Unexpected content after the first </html> closing tag')
  }

  console.log(`Validated ${filePath}`)
} catch (error) {
  console.error(`${filePath}: ${error.message}`)
  process.exitCode = 1
}

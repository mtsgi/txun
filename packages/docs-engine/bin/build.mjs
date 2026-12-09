import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildDocs } from '../src/build/builder.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../../..')

const built = await buildDocs({ repoRoot, writeOutputs: true })

if (built.apiErrors.length > 0) {
  console.error('[docs:build] API extraction errors:')
  for (const err of built.apiErrors) {
    console.error(`  - ${err}`)
  }
  process.exit(1)
}

const symbolCount = Object.values(built.apiBundle.groups).reduce((sum, g) => sum + g.symbols.length, 0)
console.log(
  `[docs:build] Built ${built.pagesByLocale.ja.length} ja + ${built.pagesByLocale.en.length} en pages, `
  + `${symbolCount} API symbols, ${built.manifest.assets.length} assets (hash=${built.manifest.contentHash}, commit=${built.manifest.commit})`
)

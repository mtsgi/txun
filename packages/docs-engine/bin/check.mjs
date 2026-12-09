import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateDocs } from '../src/build/validator.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../../..')
const args = new Set(process.argv.slice(2))

const result = await validateDocs({
  repoRoot,
  checkSamples: !args.has('--no-samples'),
  checkSync: !args.has('--no-sync')
})

if (!result.ok) {
  console.error(`[docs:check] Validation failed with ${result.issues.length} issue(s):`)
  for (const issue of result.issues) {
    console.error(`  [${issue.category}] ${issue.message}`)
  }
  process.exit(1)
}

console.log(
  `[docs:check] Passed (${result.stats.pagesJa} ja / ${result.stats.pagesEn} en pages, `
  + `${result.stats.apiSymbols} API symbols, ${result.stats.verifiedSamples} verified sample blocks, hash=${result.stats.contentHash})`
)

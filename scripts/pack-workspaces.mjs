import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const root = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const layers = root.workspaces.filter(path => path.startsWith('layers/'))
const result = spawnSync('npm', ['pack', '--dry-run', ...layers.flatMap(layer => ['--workspace', layer])], { stdio: 'inherit' })
if (result.error) throw result.error
process.exitCode = result.status ?? 1

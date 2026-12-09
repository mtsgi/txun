import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { DocsLocale, DocsManifest } from '../runtime/types.ts'
import { buildDocs } from './builder.ts'
import type { BuiltDocsOutput } from './builder.ts'

/** 検証の個別エラー。 */
export interface DocsValidationIssue {
  category: 'parity' | 'duplicate' | 'link' | 'anchor' | 'api' | 'sample' | 'sync'
  message: string
}

/** `validateDocs` の実行オプション。 */
export interface ValidateDocsOptions {
  repoRoot: string
  checkSamples?: boolean
  checkSync?: boolean
  built?: BuiltDocsOutput
}

/** `validateDocs` の検証結果。 */
export interface DocsValidationResult {
  ok: boolean
  issues: DocsValidationIssue[]
  stats: {
    pagesJa: number
    pagesEn: number
    apiSymbols: number
    verifiedSamples: number
    contentHash: string
  }
}

const REGION_START_RE = /(?:\/\/|<!--)\s*#region\s+([a-z0-9_-]+)\s*(?:-->)?/i
const REGION_END_RE = /(?:\/\/|<!--)\s*#endregion(?:\s+([a-z0-9_-]+))?\s*(?:-->)?/i

function collectExampleSnippets(examplesDir: string): Map<string, string> {
  const snippets = new Map<string, string>()
  if (!fs.existsSync(examplesDir)) return snippets

  for (const entry of fs.readdirSync(examplesDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    if (!/\.(ts|vue)$/.test(entry.name)) continue
    const fullPath = path.join(examplesDir, entry.name)
    const content = fs.readFileSync(fullPath, 'utf8')
    const baseName = entry.name.replace(/\.(ts|vue)$/, '')
    snippets.set(baseName, content.trim())

    const lines = content.split(/\r?\n/)
    let activeRegion: string | null = null
    let buffer: string[] = []
    for (const line of lines) {
      const startMatch = REGION_START_RE.exec(line)
      if (startMatch?.[1]) {
        activeRegion = startMatch[1]
        buffer = []
        continue
      }
      const endMatch = REGION_END_RE.exec(line)
      if (endMatch && activeRegion) {
        snippets.set(activeRegion, buffer.join('\n').trim())
        activeRegion = null
        buffer = []
        continue
      }
      if (activeRegion) {
        buffer.push(line)
      }
    }
  }

  return snippets
}

function listFilesRelative(dir: string, base = dir): string[] {
  if (!fs.existsSync(dir)) return []
  const result: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      result.push(...listFilesRelative(full, base))
    } else if (entry.isFile()) {
      result.push(path.relative(base, full).replaceAll('\\', '/'))
    }
  }
  return result.sort()
}

/**
 * ドキュメント品質チェックを実行する:
 * - 日英ページ ID 完全一致・重複 ID 検知
 * - 内部リンク・アンカー切れ検証（GitHub 上の相対 `.md` ファイル・見出し/明示アンカー含む）
 * - 公開 API 抽出エラー・日英説明欠損検知
 * - `docs/examples/` の TypeScript / Vue 型チェックおよび Markdown `sample="..."` 一致検証
 * - 生成物・ランタイム同期の鮮度チェック（`checkSync` 時）
 */
export async function validateDocs(options: ValidateDocsOptions): Promise<DocsValidationResult> {
  const { repoRoot, checkSamples = true, checkSync = true } = options
  const issues: DocsValidationIssue[] = []
  const built = options.built ?? await buildDocs({ repoRoot, writeOutputs: false })

  // 1. API 抽出エラー
  for (const err of built.apiErrors) {
    issues.push({ category: 'api', message: err })
  }

  // 2. 重複 ID チェック & ページ辞書構築
  const locales: readonly DocsLocale[] = ['ja', 'en']
  const pageMapByLocale: Record<DocsLocale, Map<string, (typeof built.renderedByLocale.ja)[number]>> = {
    ja: new Map(),
    en: new Map()
  }

  for (const locale of locales) {
    for (const rendered of built.renderedByLocale[locale]) {
      const id = rendered.page.id
      if (pageMapByLocale[locale].has(id)) {
        issues.push({
          category: 'duplicate',
          message: `Duplicate page ID "${id}" in docs/${locale}/ (${rendered.page.sourcePath})`
        })
      }
      pageMapByLocale[locale].set(id, rendered)
    }
  }

  // 3. 日英ページ ID の完全一致チェック
  for (const id of pageMapByLocale.ja.keys()) {
    if (!pageMapByLocale.en.has(id)) {
      issues.push({
        category: 'parity',
        message: `Page "${id}" exists in docs/ja/ but is missing in docs/en/`
      })
    }
  }
  for (const id of pageMapByLocale.en.keys()) {
    if (!pageMapByLocale.ja.has(id)) {
      issues.push({
        category: 'parity',
        message: `Page "${id}" exists in docs/en/ but is missing in docs/ja/`
      })
    }
  }

  // 各ページの有効アンカー集合を構築（見出し + API シンボル + 明示アンカー）
  const validAnchorsFor = (locale: DocsLocale, pageId: string): { rendered: Set<string>, github: Set<string> } => {
    const rendered = new Set<string>()
    const github = new Set<string>()
    const entry = pageMapByLocale[locale].get(pageId)
    if (!entry) return { rendered, github }
    for (const h of entry.page.headings) {
      rendered.add(h.id)
    }
    for (const a of entry.explicitAnchors) {
      rendered.add(a)
    }
    for (const a of entry.githubAnchors) {
      github.add(a)
    }
    if (entry.page.apiGroup) {
      const group = built.apiBundle.groups[entry.page.apiGroup]
      if (group) {
        rendered.add('api-symbols')
        for (const sym of group.symbols) {
          rendered.add(sym.anchor)
        }
      }
    }
    return { rendered, github }
  }

  // 4. ページ内の API グループ参照・内部リンク・アンカー（GitHub 互換含む）検証
  for (const locale of locales) {
    for (const rendered of built.renderedByLocale[locale]) {
      const { page, links } = rendered

      if (page.apiGroup && !built.apiBundle.groups[page.apiGroup]) {
        issues.push({
          category: 'api',
          message: `${page.sourcePath}: references unknown apiGroup "${page.apiGroup}"`
        })
      }

      // 同一ページ内アンカー重複チェック（明示アンカー重複）
      const seenHeadings = new Set<string>()
      for (const h of page.headings) {
        if (seenHeadings.has(h.id)) {
          issues.push({
            category: 'anchor',
            message: `${page.sourcePath}: duplicate heading anchor "#${h.id}"`
          })
        }
        seenHeadings.add(h.id)
      }

      for (const link of links) {
        if (link.kind === 'hash-only') {
          const anchor = link.targetAnchor ?? ''
          const anchors = validAnchorsFor(locale, page.id)
          if (!anchors.rendered.has(anchor)) {
            issues.push({
              category: 'anchor',
              message: `${page.sourcePath}: broken same-page anchor "${link.rawHref}"`
            })
          }
          if (!anchors.github.has(anchor) && !(page.apiGroup && built.apiBundle.groups[page.apiGroup]?.symbols.some(s => s.anchor === anchor))) {
            issues.push({
              category: 'anchor',
              message: `${page.sourcePath}: anchor "${link.rawHref}" does not resolve on GitHub (missing heading slug or <a id="${anchor}"></a>)`
            })
          }
        } else if (link.kind === 'relative-md') {
          if (link.targetFilePath && !fs.existsSync(link.targetFilePath)) {
            issues.push({
              category: 'link',
              message: `${page.sourcePath}: broken relative file link "${link.rawHref}" (file not found on disk for GitHub)`
            })
            continue
          }
          const targetId = link.targetPageId ?? ''
          if (!pageMapByLocale[locale].has(targetId)) {
            issues.push({
              category: 'link',
              message: `${page.sourcePath}: broken internal link "${link.rawHref}" (unknown page ID "${targetId}")`
            })
            continue
          }
          if (link.targetAnchor) {
            const anchors = validAnchorsFor(locale, targetId)
            if (!anchors.rendered.has(link.targetAnchor)) {
              issues.push({
                category: 'anchor',
                message: `${page.sourcePath}: broken link anchor "${link.rawHref}" on page "${targetId}"`
              })
            }
            if (!anchors.github.has(link.targetAnchor)) {
              issues.push({
                category: 'anchor',
                message: `${page.sourcePath}: anchor "${link.rawHref}" will not resolve on GitHub (add <a id="${link.targetAnchor}"></a> in target Markdown)`
              })
            }
          }
        } else if (link.kind === 'txun-docs') {
          const targetId = link.targetPageId || 'guide/getting-started'
          for (const checkLoc of locales) {
            if (!pageMapByLocale[checkLoc].has(targetId)) {
              issues.push({
                category: 'link',
                message: `${page.sourcePath}: broken txun://docs link "${link.rawHref}" (missing page "${targetId}" in ${checkLoc})`
              })
              continue
            }
            if (link.targetAnchor) {
              const anchors = validAnchorsFor(checkLoc, targetId)
              if (!anchors.rendered.has(link.targetAnchor)) {
                issues.push({
                  category: 'anchor',
                  message: `${page.sourcePath}: broken txun://docs anchor "${link.rawHref}" (missing "#${link.targetAnchor}" in ${checkLoc}/${targetId})`
                })
              }
            }
          }
        }
      }
    }
  }

  // 5. コンパイル・型チェック対象サンプルの検証
  let verifiedSamples = 0
  if (checkSamples) {
    const examplesDir = path.join(repoRoot, 'docs/examples')
    const examplesTsconfig = path.join(examplesDir, 'tsconfig.json')
    if (fs.existsSync(examplesTsconfig)) {
      const vueTscBin = path.join(repoRoot, 'node_modules/.bin/vue-tsc')
      const tscResult = spawnSync(vueTscBin, ['--noEmit', '-p', examplesTsconfig], {
        cwd: repoRoot,
        encoding: 'utf8'
      })
      if (tscResult.status !== 0) {
        issues.push({
          category: 'sample',
          message: `docs/examples typecheck failed:\n${(tscResult.stdout || tscResult.stderr || '').trim()}`
        })
      }
    } else {
      issues.push({
        category: 'sample',
        message: 'Missing docs/examples/tsconfig.json for sample compilation check'
      })
    }

    const snippets = collectExampleSnippets(examplesDir)
    for (const locale of locales) {
      for (const rendered of built.renderedByLocale[locale]) {
        for (const block of rendered.page.codeBlocks) {
          if (!block.sample) continue
          const expected = snippets.get(block.sample)
          if (expected === undefined) {
            issues.push({
              category: 'sample',
              message: `${rendered.page.sourcePath}: references unknown sample="${block.sample}"`
            })
            continue
          }
          if (block.code.trim() !== expected) {
            issues.push({
              category: 'sample',
              message: `${rendered.page.sourcePath}: code block sample="${block.sample}" does not match docs/examples/ verified snippet`
            })
            continue
          }
          verifiedSamples++
        }
      }
    }
  }

  // 6. 生成物とランタイム同期の鮮度チェック
  if (checkSync) {
    const layerManifestPath = path.join(repoRoot, 'layers/developer-docs/public/developer-docs/manifest.json')
    if (!fs.existsSync(layerManifestPath)) {
      issues.push({
        category: 'sync',
        message: 'Generated layer manifest missing. Run "npm run docs:build".'
      })
    } else {
      const current = JSON.parse(fs.readFileSync(layerManifestPath, 'utf8')) as DocsManifest
      if (current.contentHash !== built.manifest.contentHash) {
        issues.push({
          category: 'sync',
          message: `Generated developer-docs data is stale (found ${current.contentHash}, expected ${built.manifest.contentHash}). Run "npm run docs:build".`
        })
      }
    }

    const runtimeSrcDir = path.join(repoRoot, 'packages/docs-engine/src/runtime')
    const layerRuntimeDir = path.join(repoRoot, 'layers/developer-docs/app/generated/engine')
    const srcFiles = listFilesRelative(runtimeSrcDir)
    const dstFiles = listFilesRelative(layerRuntimeDir)
    if (JSON.stringify(srcFiles) !== JSON.stringify(dstFiles)) {
      issues.push({
        category: 'sync',
        message: 'Synced runtime files in layers/developer-docs/app/generated/engine/ differ from packages/docs-engine/src/runtime/. Run "npm run docs:build".'
      })
    } else {
      for (const rel of srcFiles) {
        const a = fs.readFileSync(path.join(runtimeSrcDir, rel))
        const b = fs.readFileSync(path.join(layerRuntimeDir, rel))
        if (!a.equals(b)) {
          issues.push({
            category: 'sync',
            message: `Synced runtime file "${rel}" is out of date. Run "npm run docs:build".`
          })
        }
      }
    }
  }

  const apiSymbols = Object.values(built.apiBundle.groups).reduce((sum, group) => sum + group.symbols.length, 0)

  return {
    ok: issues.length === 0,
    issues,
    stats: {
      pagesJa: built.pagesByLocale.ja.length,
      pagesEn: built.pagesByLocale.en.length,
      apiSymbols,
      verifiedSamples,
      contentHash: built.manifest.contentHash
    }
  }
}

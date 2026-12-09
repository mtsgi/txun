import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import type { Highlighter } from 'shiki'
import type {
  DocsApiBundle,
  DocsApiGroup,
  DocsApiMember,
  DocsApiParam,
  DocsApiSymbol,
  DocsApiSymbolKind,
  DocsLocale
} from '../runtime/types.ts'
import { getDocsHighlighter, highlightCode } from './markdown.ts'

/** `docs/api-manifest.json` 内の個別公開シンボル宣言。 */
export interface ApiManifestSymbolEntry {
  name: string
  kind: DocsApiSymbolKind
  file: string
}

/** `docs/api-manifest.json` 内のグループ定義。 */
export interface ApiManifestGroupEntry {
  id: string
  title: Record<DocsLocale, string>
  description: Record<DocsLocale, string>
  symbols: ApiManifestSymbolEntry[]
}

/** 明示的に管理する公開 API 対象一覧マニフェスト。 */
export interface ApiManifest {
  groups: ApiManifestGroupEntry[]
}

/** 言語別 API 説明オーバーライド辞書エントリ。 */
export interface ApiDescriptionEntry {
  summary: string
  returns?: string
  params?: Record<string, string>
  members?: Record<string, string>
}

/** 言語別 API 説明辞書ファイル形式。 */
export type ApiDescriptionMap = Record<string, ApiDescriptionEntry>

/** API 抽出結果（生成データ + エラー一覧）。 */
export interface ApiExtractionResult {
  bundle: DocsApiBundle
  errors: string[]
}

function getLineNumber(sourceFile: ts.SourceFile, node: ts.Node): number {
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
}

function extractLeadingJsDocText(node: ts.Node): {
  summary: string
  params: Record<string, string>
  returns?: string
} {
  const tags = ts.getJSDocTags(node)
  const params: Record<string, string> = {}
  let returns: string | undefined

  for (const tag of tags) {
    const comment = typeof tag.comment === 'string'
      ? tag.comment.trim()
      : Array.isArray(tag.comment)
        ? tag.comment.map(part => part.text).join('').trim()
        : ''
    if (ts.isJSDocParameterTag(tag)) {
      const name = tag.name.getText()
      if (name && comment) params[name] = comment.replace(/^-\s*/, '')
    } else if (ts.isJSDocReturnTag(tag) && comment) {
      returns = comment.replace(/^-\s*/, '')
    }
  }

  const jsDocs = (node as ts.Node & { jsDoc?: ts.JSDoc[] }).jsDoc ?? []
  const summaryParts: string[] = []
  for (const doc of jsDocs) {
    const comment = typeof doc.comment === 'string'
      ? doc.comment.trim()
      : Array.isArray(doc.comment)
        ? doc.comment.map(part => part.text).join('').trim()
        : ''
    if (comment) summaryParts.push(comment)
  }

  return {
    summary: summaryParts.join(' ').replace(/\s+/g, ' ').trim(),
    params,
    returns
  }
}

function cleanTypeText(raw: string): string {
  return raw
    .replace(/\bimport\([^)]+\)\./g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function formatSignatureText(raw: string): string {
  return raw
    .split('\n')
    .map(line => line.trimEnd())
    .join('\n')
    .trim()
}

function findExportedDeclaration(sourceFile: ts.SourceFile, name: string): ts.Node | undefined {
  for (const stmt of sourceFile.statements) {
    const hasExport = ts.canHaveModifiers(stmt)
      && ts.getModifiers(stmt)?.some(mod => mod.kind === ts.SyntaxKind.ExportKeyword)
    if (!hasExport) continue

    if (
      (ts.isFunctionDeclaration(stmt) || ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt) || ts.isClassDeclaration(stmt))
      && stmt.name?.text === name
    ) {
      return stmt
    }

    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.name.text === name) {
          return stmt
        }
      }
    }
  }
  return undefined
}

function extractReturnLiteralMembers(
  fnBody: ts.Block,
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
  jaDesc?: ApiDescriptionEntry,
  enDesc?: ApiDescriptionEntry
): DocsApiMember[] {
  const members: DocsApiMember[] = []
  const seen = new Set<string>()

  const collectObjectLiteral = (obj: ts.ObjectLiteralExpression): void => {
    for (const prop of obj.properties) {
      if (ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop) || ts.isMethodDeclaration(prop)) {
        const name = prop.name.getText(sourceFile).replace(/^['"]|['"]$/g, '')
        if (!name || seen.has(name)) continue
        seen.add(name)
        const doc = extractLeadingJsDocText(prop)
        const propSymbol = checker.getSymbolAtLocation(prop.name)
        const propType = propSymbol
          ? cleanTypeText(checker.typeToString(checker.getTypeOfSymbolAtLocation(propSymbol, prop), prop, ts.TypeFormatFlags.NoTruncation))
          : 'unknown'
        const isMethod = ts.isMethodDeclaration(prop) || propType.includes('=>')
        members.push({
          name,
          kind: isMethod ? 'method' : 'property',
          type: propType.length > 140 ? `${propType.slice(0, 137)}...` : propType,
          optional: false,
          description: {
            ja: jaDesc?.members?.[name] || doc.summary || '',
            en: enDesc?.members?.[name] || ''
          }
        })
      }
    }
  }

  for (const stmt of fnBody.statements) {
    if (ts.isReturnStatement(stmt) && stmt.expression) {
      if (ts.isObjectLiteralExpression(stmt.expression)) {
        collectObjectLiteral(stmt.expression)
      }
    }
  }

  return members
}

function extractPiniaStoreMembers(
  call: ts.CallExpression,
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
  jaDesc?: ApiDescriptionEntry,
  enDesc?: ApiDescriptionEntry
): DocsApiMember[] {
  const secondArg = call.arguments[1]
  if (!secondArg) return []

  // Setup Store: defineStore('id', () => { ... return { ... } })
  if (ts.isArrowFunction(secondArg) || ts.isFunctionExpression(secondArg)) {
    if (ts.isBlock(secondArg.body)) {
      return extractReturnLiteralMembers(secondArg.body, sourceFile, checker, jaDesc, enDesc)
    }
    return []
  }

  // Options Store: defineStore('id', { state: () => ({...}), getters: {...}, actions: {...} })
  if (ts.isObjectLiteralExpression(secondArg)) {
    const members: DocsApiMember[] = []
    const seen = new Set<string>()
    for (const prop of secondArg.properties) {
      if (!ts.isPropertyAssignment(prop) && !ts.isMethodDeclaration(prop)) continue
      const sectionName = prop.name.getText(sourceFile)
      if ((sectionName === 'actions' || sectionName === 'getters') && ts.isPropertyAssignment(prop) && ts.isObjectLiteralExpression(prop.initializer)) {
        for (const item of prop.initializer.properties) {
          if (!ts.isMethodDeclaration(item) && !ts.isPropertyAssignment(item)) continue
          const name = item.name.getText(sourceFile)
          if (!name || seen.has(name)) continue
          seen.add(name)
          const doc = extractLeadingJsDocText(item)
          let sigText = 'unknown'
          if (ts.isMethodDeclaration(item)) {
            const paramsText = item.parameters.map(p => p.getText(sourceFile)).join(', ')
            const retText = item.type ? item.type.getText(sourceFile) : 'void'
            sigText = `(${paramsText}) => ${retText}`
          } else if (ts.isPropertyAssignment(item)) {
            const init = item.initializer
            if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) {
              const retText = init.type ? init.type.getText(sourceFile) : 'unknown'
              sigText = sectionName === 'getters' ? retText : `(${init.parameters.map(p => p.getText(sourceFile)).join(', ')}) => ${retText}`
            }
          }
          members.push({
            name,
            kind: sectionName === 'actions' ? 'method' : 'property',
            type: cleanTypeText(sigText),
            optional: false,
            description: {
              ja: jaDesc?.members?.[name] || doc.summary || '',
              en: enDesc?.members?.[name] || ''
            }
          })
        }
      }
    }
    return members
  }

  return []
}

function extractVueComponentSymbol(options: {
  entry: ApiManifestSymbolEntry
  repoRoot: string
  jaDesc?: ApiDescriptionEntry
  enDesc?: ApiDescriptionEntry
  highlighter: Highlighter
}): { symbol?: DocsApiSymbol, error?: string } {
  const { entry, repoRoot, jaDesc, enDesc, highlighter } = options
  const absPath = path.resolve(repoRoot, entry.file)
  if (!fs.existsSync(absPath)) {
    return { error: `API manifest source file not found: ${entry.file}` }
  }
  const vueRaw = fs.readFileSync(absPath, 'utf8')
  const scriptMatch = /<script\b[^>]*\bsetup\b[^>]*>([\s\S]*?)<\/script>/i.exec(vueRaw)
  const scriptContent = scriptMatch?.[1] ?? ''
  const lineOffset = scriptMatch
    ? vueRaw.slice(0, scriptMatch.index).split('\n').length
    : 1

  const sf = ts.createSourceFile(`${entry.name}.ts`, scriptContent, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const members: DocsApiMember[] = []
  const propLines: string[] = []
  const emitLines: string[] = []
  const exposeLines: string[] = []

  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const fnName = node.expression.text
      if (fnName === 'defineProps' && node.typeArguments?.[0]) {
        const typeArg = node.typeArguments[0]
        if (ts.isTypeLiteralNode(typeArg)) {
          for (const member of typeArg.members) {
            if (ts.isPropertySignature(member) && member.name) {
              const propName = member.name.getText(sf)
              const propType = member.type ? cleanTypeText(member.type.getText(sf)) : 'unknown'
              const optional = Boolean(member.questionToken)
              const doc = extractLeadingJsDocText(member)
              propLines.push(`  ${propName}${optional ? '?' : ''}: ${propType}`)
              members.push({
                name: propName,
                kind: 'prop',
                type: propType,
                optional,
                description: {
                  ja: jaDesc?.members?.[propName] || doc.summary || '',
                  en: enDesc?.members?.[propName] || ''
                }
              })
            }
          }
        }
      } else if (fnName === 'defineEmits' && node.typeArguments?.[0]) {
        const typeArg = node.typeArguments[0]
        if (ts.isTypeLiteralNode(typeArg)) {
          for (const member of typeArg.members) {
            if (ts.isPropertySignature(member) && member.name) {
              const emitName = member.name.getText(sf).replace(/^['"]|['"]$/g, '')
              const emitType = member.type ? cleanTypeText(member.type.getText(sf)) : '[]'
              emitLines.push(`  ${emitName}: ${emitType}`)
              members.push({
                name: emitName,
                kind: 'emit',
                type: emitType,
                optional: false,
                description: {
                  ja: jaDesc?.members?.[emitName] || '',
                  en: enDesc?.members?.[emitName] || ''
                }
              })
            }
          }
        }
      } else if (fnName === 'defineExpose' && node.arguments[0] && ts.isObjectLiteralExpression(node.arguments[0])) {
        for (const prop of node.arguments[0].properties) {
          if (ts.isShorthandPropertyAssignment(prop) || ts.isPropertyAssignment(prop) || ts.isMethodDeclaration(prop)) {
            const exposeName = prop.name.getText(sf)
            exposeLines.push(`  ${exposeName}`)
            members.push({
              name: exposeName,
              kind: 'expose',
              type: 'exposed method / ref',
              optional: false,
              description: {
                ja: jaDesc?.members?.[exposeName] || '',
                en: enDesc?.members?.[exposeName] || ''
              }
            })
          }
        }
      }
    }
    ts.forEachChild(node, visit)
  }

  visit(sf)

  const sigParts: string[] = [`<${entry.name} />`]
  if (propLines.length > 0) {
    sigParts.push(`// Props\n{\n${propLines.join('\n')}\n}`)
  }
  if (emitLines.length > 0) {
    sigParts.push(`// Emits\n{\n${emitLines.join('\n')}\n}`)
  }
  if (exposeLines.length > 0) {
    sigParts.push(`// Exposed\n{\n${exposeLines.join('\n')}\n}`)
  }

  const signature = sigParts.join('\n\n')
  const jaSummary = jaDesc?.summary?.trim() || ''
  const enSummary = enDesc?.summary?.trim() || ''
  if (!jaSummary || !enSummary) {
    return { error: `Missing bilingual description (ja/en) for component "${entry.name}"` }
  }

  return {
    symbol: {
      anchor: entry.name.toLowerCase(),
      name: entry.name,
      kind: 'component',
      signature,
      signatureHtml: highlightCode(highlighter, signature, 'ts'),
      summary: { ja: jaSummary, en: enSummary },
      params: [],
      members,
      source: {
        file: entry.file,
        line: lineOffset
      }
    }
  }
}

/**
 * 明示的な公開 API 対象一覧（`docs/api-manifest.json`）に基づき、
 * TypeScript ソース・TSDoc・Vue SFC から公開 API データ（`api.json`）を自動生成する。
 */
export async function extractApiBundle(options: {
  repoRoot: string
  manifestPath?: string
  jaDescriptionsPath?: string
  enDescriptionsPath?: string
  version: string
  commit: string
  contentHash?: string
  highlighter?: Highlighter
}): Promise<ApiExtractionResult> {
  const { repoRoot, version, commit } = options
  const manifestPath = options.manifestPath ?? path.join(repoRoot, 'docs/api-manifest.json')
  const jaDescPath = options.jaDescriptionsPath ?? path.join(repoRoot, 'docs/api-descriptions/ja.json')
  const enDescPath = options.enDescriptionsPath ?? path.join(repoRoot, 'docs/api-descriptions/en.json')

  const errors: string[] = []
  if (!fs.existsSync(manifestPath)) {
    return {
      bundle: { version, commit, contentHash: options.contentHash ?? '', groups: {} },
      errors: [`API manifest not found: ${manifestPath}`]
    }
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as ApiManifest
  const jaDescriptions: ApiDescriptionMap = fs.existsSync(jaDescPath)
    ? JSON.parse(fs.readFileSync(jaDescPath, 'utf8')) as ApiDescriptionMap
    : {}
  const enDescriptions: ApiDescriptionMap = fs.existsSync(enDescPath)
    ? JSON.parse(fs.readFileSync(enDescPath, 'utf8')) as ApiDescriptionMap
    : {}

  const tsFiles = new Set<string>()
  for (const group of manifest.groups) {
    for (const sym of group.symbols) {
      if (sym.kind !== 'component' && sym.file.endsWith('.ts')) {
        const abs = path.resolve(repoRoot, sym.file)
        if (fs.existsSync(abs)) tsFiles.add(abs)
        else errors.push(`API source file does not exist: ${sym.file} (for ${sym.name})`)
      }
    }
  }

  const program = ts.createProgram({
    rootNames: Array.from(tsFiles),
    options: {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noUncheckedIndexedAccess: true,
      skipLibCheck: true,
      noEmit: true
    }
  })
  const checker = program.getTypeChecker()
  const highlighter = options.highlighter ?? await getDocsHighlighter()
  const groups: Record<string, DocsApiGroup> = {}

  for (const groupEntry of manifest.groups) {
    const symbols: DocsApiSymbol[] = []
    const seenAnchors = new Set<string>()

    for (const symEntry of groupEntry.symbols) {
      const descKey = `${groupEntry.id}.${symEntry.name}`
      const jaDesc = jaDescriptions[descKey]
      const enDesc = enDescriptions[descKey]

      if (symEntry.kind === 'component') {
        const result = extractVueComponentSymbol({
          entry: symEntry,
          repoRoot,
          jaDesc,
          enDesc,
          highlighter
        })
        if (result.error) errors.push(result.error)
        if (result.symbol) {
          if (seenAnchors.has(result.symbol.anchor)) {
            errors.push(`Duplicate API anchor "${result.symbol.anchor}" in group "${groupEntry.id}"`)
          }
          seenAnchors.add(result.symbol.anchor)
          symbols.push(result.symbol)
        }
        continue
      }

      const absPath = path.resolve(repoRoot, symEntry.file)
      const sourceFile = program.getSourceFile(absPath)
      if (!sourceFile) {
        errors.push(`Failed to load TypeScript source file: ${symEntry.file}`)
        continue
      }

      const decl = findExportedDeclaration(sourceFile, symEntry.name)
      if (!decl) {
        errors.push(`Exported symbol "${symEntry.name}" not found in ${symEntry.file}`)
        continue
      }

      const jsDoc = extractLeadingJsDocText(decl)
      const jaSummary = jaDesc?.summary?.trim() || jsDoc.summary
      const enSummary = enDesc?.summary?.trim() || ''

      if (!jaSummary) {
        errors.push(`Missing Japanese description for API symbol "${descKey}"`)
      }
      if (!enSummary) {
        errors.push(`Missing English description for API symbol "${descKey}"`)
      }

      const line = getLineNumber(sourceFile, decl)
      const params: DocsApiParam[] = []
      const members: DocsApiMember[] = []
      let returnType: string | undefined
      let returns: Record<DocsLocale, string> | undefined
      let signature = ''

      if (ts.isFunctionDeclaration(decl)) {
        for (const p of decl.parameters) {
          const pName = p.name.getText(sourceFile)
          const pType = p.type
            ? cleanTypeText(p.type.getText(sourceFile))
            : cleanTypeText(checker.typeToString(checker.getTypeAtLocation(p)))
          const optional = Boolean(p.questionToken || p.initializer)
          const defaultValue = p.initializer ? p.initializer.getText(sourceFile) : undefined
          params.push({
            name: pName,
            type: pType,
            optional,
            ...(defaultValue ? { defaultValue } : {}),
            description: {
              ja: jaDesc?.params?.[pName] || jsDoc.params[pName] || '',
              en: enDesc?.params?.[pName] || ''
            }
          })
        }

        const fnSig = checker.getSignatureFromDeclaration(decl)
        const inferredRet = decl.type
          ? cleanTypeText(decl.type.getText(sourceFile))
          : fnSig
            ? cleanTypeText(checker.typeToString(checker.getReturnTypeOfSignature(fnSig), decl, ts.TypeFormatFlags.NoTruncation))
            : 'void'
        returnType = inferredRet.length > 220 ? `${inferredRet.slice(0, 217)}...` : inferredRet

        const jaRet = jaDesc?.returns || jsDoc.returns || ''
        const enRet = enDesc?.returns || ''
        if (jaRet || enRet) {
          returns = { ja: jaRet, en: enRet }
        }

        const typeParamsText = decl.typeParameters?.length
          ? `<${decl.typeParameters.map(tp => tp.getText(sourceFile)).join(', ')}>`
          : ''
        const paramsText = decl.parameters.map(p => p.getText(sourceFile)).join(', ')
        const compactRet = symEntry.kind === 'composable' && returnType.length > 90
          ? 'ComposableReturn'
          : returnType
        signature = `function ${symEntry.name}${typeParamsText}(${paramsText}): ${compactRet}`

        if (symEntry.kind === 'composable' && decl.body) {
          members.push(...extractReturnLiteralMembers(decl.body, sourceFile, checker, jaDesc, enDesc))
        }
      } else if (ts.isInterfaceDeclaration(decl)) {
        signature = formatSignatureText(decl.getText(sourceFile))
        for (const member of decl.members) {
          if ((ts.isPropertySignature(member) || ts.isMethodSignature(member)) && member.name) {
            const mName = member.name.getText(sourceFile)
            const mDoc = extractLeadingJsDocText(member)
            const mType = ts.isPropertySignature(member)
              ? (member.type ? cleanTypeText(member.type.getText(sourceFile)) : 'unknown')
              : `(${member.parameters.map(p => p.getText(sourceFile)).join(', ')}) => ${member.type ? cleanTypeText(member.type.getText(sourceFile)) : 'void'}`
            members.push({
              name: mName,
              kind: ts.isMethodSignature(member) ? 'method' : 'property',
              type: mType,
              optional: Boolean(member.questionToken),
              description: {
                ja: jaDesc?.members?.[mName] || mDoc.summary || '',
                en: enDesc?.members?.[mName] || ''
              }
            })
          }
        }
      } else if (ts.isTypeAliasDeclaration(decl)) {
        signature = formatSignatureText(decl.getText(sourceFile))
        if (ts.isTypeLiteralNode(decl.type)) {
          for (const member of decl.type.members) {
            if (ts.isPropertySignature(member) && member.name) {
              const mName = member.name.getText(sourceFile)
              const mDoc = extractLeadingJsDocText(member)
              const mType = member.type ? cleanTypeText(member.type.getText(sourceFile)) : 'unknown'
              members.push({
                name: mName,
                kind: 'property',
                type: mType,
                optional: Boolean(member.questionToken),
                description: {
                  ja: jaDesc?.members?.[mName] || mDoc.summary || '',
                  en: enDesc?.members?.[mName] || ''
                }
              })
            }
          }
        }
      } else if (ts.isClassDeclaration(decl)) {
        const heritage = decl.heritageClauses?.map(h => h.getText(sourceFile)).join(' ') ?? ''
        const ctor = decl.members.find(ts.isConstructorDeclaration)
        const ctorSig = ctor
          ? `  constructor(${ctor.parameters.map(p => p.getText(sourceFile)).join(', ')})`
          : ''
        signature = `class ${symEntry.name}${heritage ? ` ${heritage}` : ''} {\n${ctorSig}\n}`
        if (ctor) {
          for (const p of ctor.parameters) {
            const pName = p.name.getText(sourceFile)
            const pType = p.type ? cleanTypeText(p.type.getText(sourceFile)) : 'unknown'
            params.push({
              name: pName,
              type: pType,
              optional: Boolean(p.questionToken || p.initializer),
              description: {
                ja: jaDesc?.params?.[pName] || '',
                en: enDesc?.params?.[pName] || ''
              }
            })
          }
        }
      } else if (ts.isVariableStatement(decl)) {
        const varDecl = decl.declarationList.declarations.find(d => ts.isIdentifier(d.name) && d.name.text === symEntry.name)
        if (!varDecl) {
          errors.push(`Variable declaration "${symEntry.name}" not found in ${symEntry.file}`)
          continue
        }
        if (symEntry.kind === 'store' && varDecl.initializer && ts.isCallExpression(varDecl.initializer)) {
          const storeIdArg = varDecl.initializer.arguments[0]?.getText(sourceFile) ?? `'${symEntry.name}'`
          signature = `const ${symEntry.name}: StoreDefinition<${storeIdArg}>`
          members.push(...extractPiniaStoreMembers(varDecl.initializer, sourceFile, checker, jaDesc, enDesc))
        } else {
          const varType = varDecl.type
            ? cleanTypeText(varDecl.type.getText(sourceFile))
            : cleanTypeText(checker.typeToString(checker.getTypeAtLocation(varDecl), varDecl, ts.TypeFormatFlags.NoTruncation))
          const shortType = varType.length > 180 ? `${varType.slice(0, 177)}...` : varType
          signature = `const ${symEntry.name}: ${shortType}`
        }
      }

      const anchor = symEntry.name.toLowerCase()
      if (seenAnchors.has(anchor)) {
        errors.push(`Duplicate API anchor "${anchor}" in group "${groupEntry.id}"`)
      }
      seenAnchors.add(anchor)

      symbols.push({
        anchor,
        name: symEntry.name,
        kind: symEntry.kind,
        signature,
        signatureHtml: highlightCode(highlighter, signature, 'ts'),
        summary: {
          ja: jaSummary,
          en: enSummary
        },
        params,
        ...(returnType ? { returnType } : {}),
        ...(returns ? { returns } : {}),
        members,
        source: {
          file: symEntry.file,
          line
        }
      })
    }

    groups[groupEntry.id] = {
      id: groupEntry.id,
      title: groupEntry.title,
      description: groupEntry.description,
      symbols
    }
  }

  return {
    bundle: {
      version,
      commit,
      contentHash: options.contentHash ?? '',
      groups
    },
    errors
  }
}

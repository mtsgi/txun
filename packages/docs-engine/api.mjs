import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { highlightCode } from './markdown.mjs'

const flags = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope
const locales = ['ja', 'en']
const kinds = new Set(['function', 'composable', 'store', 'interface', 'type', 'constant', 'class', 'component'])

const json = path => JSON.parse(readFileSync(path, 'utf8'))

function controls(hiddenProps) {
  return hiddenProps.filter(prop => !prop.name.startsWith('$') && !prop.name.startsWith('_'))
}

function symbolDocumentation(symbol, checker) {
  return ts.displayPartsToString(symbol?.getDocumentationComment(checker))
}

function symbolTag(symbol, tag, checker) {
  return ts.displayPartsToString(symbol?.getJsDocTags(checker).find(item => item.name === tag)?.text)
}

function signaturesFor(type, name, node, checker) {
  return type.getCallSignatures().map(signature => `${name}${checker.signatureToString(signature, node, flags)}`)
}

function explain(keys, select, localized, fallback = '') {
  return Object.fromEntries(locales.map(locale => [locale, select(localized[locale], keys) ?? (locale === 'ja' ? fallback : '')]))
}

function memberFor(prop, kind, node, checker, localized) {
  const declared = prop.valueDeclaration ?? prop.declarations?.[0] ?? node
  const type = checker.getTypeOfSymbolAtLocation(prop, declared)
  const inferredKind = kind ?? (type.getCallSignatures().length ? 'method' : 'property')
  return {
    name: prop.name,
    kind: inferredKind,
    type: checker.typeToString(type, declared, flags),
    optional: Boolean(prop.flags & ts.SymbolFlags.Optional),
    description: explain(prop.name, (entry, name) => entry.members?.[name], localized, symbolDocumentation(prop, checker))
  }
}

function paramsFor(signatures, checker, localized) {
  const params = new Map()
  for (const signature of signatures) {
    for (const prop of signature.parameters) {
      const node = prop.valueDeclaration ?? prop.declarations?.[0]
      if (!node) throw new Error(`Missing API parameter declaration for ${prop.name}`)
      const name = ts.isParameter(node) && ts.isBindingPattern(node.name) ? node.name.getText() : prop.name
      const parameter = memberFor(prop, 'prop', node, checker, localized)
      const fallback = symbolDocumentation(prop, checker)
      const description = explain(name, (entry, key) => entry.params?.[key], localized, fallback)
      const defaultValue = ts.isParameter(node) ? node.initializer?.getText() : undefined
      const optional = parameter.optional || Boolean(ts.isParameter(node) && (node.questionToken || node.initializer))
      params.set(JSON.stringify([name, parameter.type, optional, defaultValue]), { name, type: parameter.type, optional, defaultValue, description })
    }
  }
  return [...params.values()]
}

function componentContract(source, name, checker, localized) {
  const macros = new Map([['defineProps', 'props'], ['defineEmits', 'emits'], ['defineSlots', 'slots'], ['defineExpose', 'expose']])
  const contracts = new Map()
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const key = macros.get(node.expression.text)
      const arg = node.typeArguments?.[0] ?? node.arguments[0]
      if (key && arg) {
        contracts.set(key, arg)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)

  const members = []
  const lines = []
  for (const [key, node] of contracts) {
    const type = ts.isTypeNode(node) ? checker.getTypeFromTypeNode(node) : checker.getTypeAtLocation(node)
    const properties = checker.getPropertiesOfType(type)
    const kind = key === 'props' ? 'prop' : key === 'emits' ? 'emit' : 'expose'
    members.push(...properties.map(prop => memberFor(prop, kind, node, checker, localized)))
    const rendered = ts.isTypeNode(node) ? node.getText() : checker.typeToString(type, node, flags)
    lines.push(`  ${key}: ${rendered}`)
  }
  return {
    signature: lines.length ? `interface ${name} {\n${lines.join('\n')}\n}` : `interface ${name} {}`,
    line: contracts.size ? source.getLineAndCharacterOfPosition(contracts.values().next().value.getStart()).line + 1 : 1,
    params: [],
    members
  }
}

function readSymbol(source, name, kind, checker, localized) {
  const module = checker.getSymbolAtLocation(source)
  const exported = module && checker.getExportsOfModule(module).find(symbol => symbol.name === name)
  if (!exported) throw new Error(`Missing API export ${name} from ${source.fileName}`)
  const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported
  const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0]
  if (!declaration) throw new Error(`Missing declaration for ${name}`)

  const type = checker.getTypeOfSymbolAtLocation(symbol, declaration)
  const callables = type.getCallSignatures()
  const line = source.getLineAndCharacterOfPosition(declaration.getStart()).line + 1
  const summary = symbolDocumentation(symbol, checker)
  const returns = explain('', entry => entry.returns, localized, symbolTag(symbol, 'returns', checker))
  if (ts.isInterfaceDeclaration(declaration) || ts.isTypeAliasDeclaration(declaration)) {
    const members = checker.getPropertiesOfType(checker.getDeclaredTypeOfSymbol(symbol))
      .filter(prop => prop.declarations?.some((node) => {
        const fileName = node.getSourceFile().fileName
        return fileName.includes('/layers/core/') || fileName.includes('/layers/browser/')
      }))
      .map(prop => memberFor(prop, undefined, declaration, checker, localized))
    return { signature: declaration.getText(), line, params: [], members, summary, returns }
  }

  if (type.flags & ts.TypeFlags.Any) throw new Error(`Unresolved type for ${name}`)
  if (ts.isClassDeclaration(declaration)) {
    const constructors = type.getConstructSignatures()
    const classType = checker.getDeclaredTypeOfSymbol(symbol)
    const members = classType.getProperties().filter(prop => prop.declarations?.some(node => node.parent === declaration))
      .map(prop => memberFor(prop, undefined, declaration, checker, localized))
    const constructorLines = constructors.map((item) => {
      const text = checker.signatureToString(item, declaration, flags)
      return '  constructor' + text.slice(0, text.lastIndexOf('):') + 1)
    })
    const heritage = declaration.heritageClauses?.map(item => item.getText()).join(' ')
    const signature = `class ${name}${heritage ? ' ' + heritage : ''} {\n${[...constructorLines, ...members.map(item => `  ${item.name}: ${item.type}`)].join('\n')}\n}`
    return { signature, line, params: paramsFor(constructors, checker, localized), members, summary, returns }
  }

  const returnTypes = [...new Set(callables.map(callable => checker.typeToString(callable.getReturnType(), declaration, flags)))]
  const returnType = returnTypes.join('\n')
  const properties = new Map()
  if (kind === 'composable' || kind === 'store') {
    for (const callable of callables) {
      const props = controls(checker.getPropertiesOfType(callable.getReturnType()))
      for (const prop of props) properties.set(prop.name, prop)
    }
  }
  const members = [...properties.values()].map(prop => memberFor(prop, undefined, declaration, checker, localized))
  const signature = callables.length
    ? signaturesFor(type, `function ${name}`, declaration, checker).join('\n')
    : `const ${name}: ${checker.typeToString(type, declaration, flags)}`
  return { signature, line, params: paramsFor(callables, checker, localized), returnType, members, summary, returns }
}

/** 公開対象一覧を、実ソースと Nuxt の型情報から API カードに変換する。 */
export function generateApi(root) {
  const { groups } = json(resolve(root, 'docs/api-manifest.json'))
  const dictionaries = Object.fromEntries(locales.map(locale => [locale, json(resolve(root, `docs/api-descriptions/${locale}.json`))]))
  const expectedKeys = new Set()
  const groupIds = new Set()
  const sources = new Set([resolve(root, '.nuxt/nuxt.d.ts')])
  const virtual = new Map()
  for (const { id, symbols } of groups) {
    if (groupIds.has(id)) throw new Error(`Duplicate API group: ${id}`)
    groupIds.add(id)
    for (const { name, kind, file } of symbols) {
      const key = `${id}.${name}`
      if (expectedKeys.has(key) || !kinds.has(kind)) throw new Error(`Duplicate or invalid API symbol: ${key}`)
      expectedKeys.add(key)
      const path = resolve(root, file)
      if (kind === 'component') {
        const raw = readFileSync(path, 'utf8')
        const match = /<script\b[^>]*>([\s\S]*?)<\/script>/.exec(raw)
        if (!match) throw new Error(`Missing Vue script: ${file}`)
        const padding = '\n'.repeat(raw.slice(0, match.index).split('\n').length - 1)
        virtual.set(path + '.ts', padding + match[1] + '\nexport {}\n')
        sources.add(path + '.ts')
      } else {
        sources.add(path)
      }
    }
  }
  for (const [locale, dictionary] of Object.entries(dictionaries)) {
    for (const key of expectedKeys) {
      if (typeof dictionary[key]?.summary !== 'string' || !dictionary[key].summary.trim()) throw new Error(`Missing API description: ${locale}/${key}`)
    }
    for (const key of Object.keys(dictionary)) {
      if (!expectedKeys.has(key)) throw new Error(`Unused API description: ${locale}/${key}`)
    }
  }

  const configFile = resolve(root, '.nuxt/tsconfig.app.json')
  const read = ts.readConfigFile(configFile, ts.sys.readFile)
  if (read.error) throw new Error(ts.flattenDiagnosticMessageText(read.error.messageText, '\n'))
  const config = ts.parseJsonConfigFileContent(read.config, ts.sys, resolve(root, '.nuxt'))
  const host = ts.createCompilerHost(config.options)
  const normalSource = host.getSourceFile.bind(host)
  host.getSourceFile = (file, languageVersion, ...args) => {
    const text = virtual.get(file)
    return text === undefined ? normalSource(file, languageVersion, ...args) : ts.createSourceFile(file, text, languageVersion, true)
  }
  const program = ts.createProgram([...sources], config.options, host)
  const checker = program.getTypeChecker()

  return Object.fromEntries(groups.map(({ id, title, description, symbols }) => {
    const anchors = new Set()
    const docs = symbols.map(({ name, kind, file }) => {
      const anchor = name.toLowerCase()
      if (!/^[a-z][a-z0-9_-]*$/.test(anchor) || anchors.has(anchor)) throw new Error(`Invalid API anchor: ${id}.${name}`)
      anchors.add(anchor)
      const key = `${id}.${name}`
      const localized = Object.fromEntries(locales.map(locale => [locale, dictionaries[locale][key]]))
      const source = program.getSourceFile(resolve(root, kind === 'component' ? file + '.ts' : file))
      if (!source) throw new Error(`Missing API source: ${file}`)
      const raw = kind === 'component'
        ? componentContract(source, name, checker, localized)
        : readSymbol(source, name, kind, checker, localized)
      return {
        ...raw, name, anchor, kind,
        source: { file, line: raw.line },
        summary: explain('', entry => entry.summary, localized, raw.summary),
        signatureHtml: highlightCode(raw.signature, 'ts')
      }
    })
    return [id, { id, title, description, symbols: docs }]
  }))
}

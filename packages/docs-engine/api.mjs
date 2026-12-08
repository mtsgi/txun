import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { apiSurface } from './api-surface.mjs'

const flags = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope

function commentFor(symbol, checker) {
  const description = ts.displayPartsToString(symbol.getDocumentationComment(checker))
  const tags = symbol.getJsDocTags(checker).map(tag => `@${tag.name} ${ts.displayPartsToString(tag.text)}`)
  const lines = [description, ...tags].filter(Boolean).join('\n').split('\n')
  return lines.filter(Boolean).map(line => `// ${line}`).join('\n')
}

function signatureFor(symbol, declaration, checker, name) {
  const type = checker.getTypeOfSymbolAtLocation(symbol, declaration)
  if (type.flags & ts.TypeFlags.Any) throw new Error(`Unresolved type for ${name}`)
  const signatures = type.getCallSignatures()
  if (!signatures.length) return `${name}: ${checker.typeToString(type, declaration, flags)}`
  return signatures.map(signature => `${name}${checker.signatureToString(signature, declaration, flags)}`).join('\n')
}

function componentContract(file, name) {
  const text = readFileSync(file, 'utf8')
  const script = /<script\b[^>]*>([\s\S]*?)<\/script>/.exec(text)?.[1]
  if (script === undefined) throw new Error(`Missing Vue script: ${file}`)
  const source = ts.createSourceFile(file + '.ts', script, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const macros = new Map([['defineProps', 'props'], ['defineEmits', 'emits'], ['defineSlots', 'slots']])
  const contracts = new Map()
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const key = macros.get(node.expression.text)
      if (key) {
        const contract = node.typeArguments?.[0] ?? node.arguments[0]
        if (!contract) throw new Error(`Missing component contract: ${name}.${key}`)
        contracts.set(key, contract.getText(source))
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  const lines = [...macros.values()].map(key => `  ${key}: ${contracts.get(key) ?? '{}'}`)
  return `interface ${name} {\n${lines.join('\n')}\n}`
}

export function generateApi(root) {
  const configFile = resolve(root, '.nuxt/tsconfig.app.json')
  const read = ts.readConfigFile(configFile, ts.sys.readFile)
  if (read.error) throw new Error(ts.flattenDiagnosticMessageText(read.error.messageText, '\n'))
  const config = ts.parseJsonConfigFileContent(read.config, ts.sys, resolve(root, '.nuxt'))
  const core = resolve(root, 'layers/core/app')
  const sources = Object.values(apiSurface).flat().map(([path]) => resolve(core, path)).filter(path => path.endsWith('.ts'))
  const program = ts.createProgram([...new Set([...sources, resolve(root, '.nuxt/nuxt.d.ts')])], config.options)
  const checker = program.getTypeChecker()

  return new Map(Object.entries(apiSurface).map(([section, entries]) => {
    const blocks = entries.map(([path, name, members]) => {
      const sourceLabel = `layers/core/app/${path}`
      const file = resolve(core, path)
      if (path.endsWith('.vue')) return { name, sourceLabel, signature: componentContract(file, name) }
      const source = program.getSourceFile(file)
      const module = source && checker.getSymbolAtLocation(source)
      const exported = module && checker.getExportsOfModule(module).find(symbol => symbol.name === name)
      if (!exported) throw new Error(`Missing API export ${name} from ${sourceLabel}`)
      const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported
      const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0]
      if (!declaration) throw new Error(`Missing declaration for ${name}`)
      const comments = commentFor(symbol, checker)
      let signature
      if (ts.isInterfaceDeclaration(declaration) || ts.isTypeAliasDeclaration(declaration) || ts.isClassDeclaration(declaration)) {
        signature = ts.isClassDeclaration(declaration)
          ? declaration.getText().replace(/\{[\s\S]*$/, '{\n' + declaration.members
              .filter(member => ts.isPropertyDeclaration(member) || ts.isConstructorDeclaration(member))
              .map(member => ts.isConstructorDeclaration(member)
                ? `  constructor(${member.parameters.map(parameter => parameter.getText()).join(', ')})`
                : `  ${member.name.getText()}: ${checker.typeToString(checker.getTypeAtLocation(member), member, flags)}`)
              .join('\n') + '\n}')
          : declaration.getText()
      } else if (members) {
        const type = checker.getTypeOfSymbolAtLocation(symbol, declaration)
        const callable = type.getCallSignatures()[0]
        if (!callable) throw new Error(`Cannot resolve API return type for ${name}`)
        const result = callable.getReturnType()
        const parameters = callable.getDeclaration().parameters.map(parameter => parameter.getText()).join(', ')
        const properties = members.map((property) => {
          const member = result.getProperty(property)
          const node = member?.valueDeclaration ?? member?.declarations?.[0] ?? declaration
          if (!member) throw new Error(`Missing API member ${name}.${property}`)
          return [commentFor(member, checker), signatureFor(member, node, checker, property)].filter(Boolean).join('\n')
        })
        signature = `function ${name}(${parameters}): {\n${properties.map(property => property.split('\n').map(line => '  ' + line).join('\n')).join('\n\n')}\n}`
      } else {
        signature = signatureFor(symbol, declaration, checker, name)
      }
      return { name, sourceLabel, signature: [comments, signature].filter(Boolean).join('\n') }
    })
    return [section, blocks]
  }))
}

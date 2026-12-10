import { basenameFsPath } from '#layers/txunos-core/app/utils/filesystem-path'
import { fileExtension } from '#layers/txunos-core/app/utils/intent'

type Format = { label: string, extensions: string[], filenames?: string[], mimeTypes?: string[], aliases?: string[] }

export const formats = {
  plain: { label: 'Plain Text', extensions: ['txt', 'text', 'log'], mimeTypes: ['text/plain'], aliases: ['text', 'plaintext'] },
  markdown: { label: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkd'], mimeTypes: ['text/markdown'] },
  javascript: { label: 'JavaScript', extensions: ['js', 'mjs', 'cjs'], mimeTypes: ['text/javascript', 'application/javascript'] },
  typescript: { label: 'TypeScript', extensions: ['ts', 'mts', 'cts'], mimeTypes: ['text/typescript'] },
  jsx: { label: 'JSX', extensions: ['jsx'], mimeTypes: ['text/jsx'] },
  tsx: { label: 'TSX', extensions: ['tsx'], mimeTypes: ['text/tsx'] },
  vue: { label: 'Vue', extensions: ['vue'] },
  html: { label: 'HTML', extensions: ['html', 'htm'], mimeTypes: ['text/html'] },
  css: { label: 'CSS', extensions: ['css'], mimeTypes: ['text/css'] },
  scss: { label: 'SCSS', extensions: ['scss'], mimeTypes: ['text/x-scss'] },
  json: { label: 'JSON', extensions: ['json'], mimeTypes: ['application/json'] },
  python: { label: 'Python', extensions: ['py', 'pyw'], mimeTypes: ['text/x-python'] },
  c: { label: 'C', extensions: ['c', 'h'], mimeTypes: ['text/x-c'] },
  cpp: { label: 'C++', extensions: ['cpp', 'cc', 'cxx', 'hpp', 'hh', 'hxx'], mimeTypes: ['text/x-c++'], aliases: ['c++'] },
  csharp: { label: 'C#', extensions: ['cs'], mimeTypes: ['text/x-csharp'], aliases: ['c#'] },
  java: { label: 'Java', extensions: ['java'], mimeTypes: ['text/x-java'] },
  rust: { label: 'Rust', extensions: ['rs'], mimeTypes: ['text/x-rust'] },
  go: { label: 'Go', extensions: ['go'], mimeTypes: ['text/x-go'] },
  php: { label: 'PHP', extensions: ['php', 'phtml'], mimeTypes: ['application/x-php', 'text/x-php'] },
  ruby: { label: 'Ruby', extensions: ['rb'], filenames: ['Gemfile', 'Rakefile'], mimeTypes: ['text/x-ruby'] },
  xml: { label: 'XML', extensions: ['xml', 'xsl', 'xsd'], mimeTypes: ['text/xml', 'application/xml'] },
  yaml: { label: 'YAML', extensions: ['yaml', 'yml'], mimeTypes: ['text/yaml', 'application/yaml', 'application/x-yaml'] },
  toml: { label: 'TOML', extensions: ['toml'], mimeTypes: ['application/toml'] },
  sql: { label: 'SQL', extensions: ['sql'], mimeTypes: ['application/sql', 'text/x-sql'] },
  shell: { label: 'Shell', extensions: ['sh', 'bash', 'zsh'], filenames: ['.bashrc', '.zshrc', '.profile'], mimeTypes: ['application/x-sh', 'text/x-shellscript'], aliases: ['shell', 'bash', 'sh'] },
  dockerfile: { label: 'Dockerfile', extensions: ['dockerfile', 'containerfile'], filenames: ['Dockerfile', 'Containerfile'] }
} satisfies Record<string, Format>

export type LanguageId = keyof typeof formats
const entries = Object.entries<Format>(formats) as [LanguageId, Format][]

export const fileConditions = {
  filenames: entries.flatMap(([, format]) => format.filenames ?? []),
  extensions: entries.flatMap(([, format]) => format.extensions),
  mimeTypes: entries.flatMap(([, format]) => format.mimeTypes ?? [])
}

export function detectLanguage(path: string): LanguageId {
  const name = basenameFsPath(path).toLowerCase()
  const suffix = fileExtension(name)
  return entries.find(([, format]) => format.filenames?.some(filename => filename.toLowerCase() === name))?.[0]
    ?? entries.find(([, format]) => format.extensions.includes(suffix ?? ''))?.[0]
    ?? 'plain'
}

export function fenceLanguage(info: string): LanguageId {
  const label = info.trim().split(/\s+/, 1)[0]?.toLowerCase()
  return entries.find(([id, format]) => label && (id === label || format.extensions.includes(label) || format.aliases?.includes(label)))?.[0]
    ?? 'plain'
}

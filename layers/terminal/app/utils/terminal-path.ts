import { DesktopFileSystemError } from '#layers/txunos-core/app/utils/filesystem-types'
import type { FileRef, FileSystemMount } from '#layers/txunos-core/app/utils/filesystem-types'
import { resolveFsPath } from '#layers/txunos-core/app/utils/filesystem-path'

/** コマンド中の引用符を除いた値と、入力上の開始位置。 */
export interface TerminalToken {
  value: string
  start: number
}

/** 引用符付き入力を解析し、補完時は入力途中の引用符も受け付ける。 */
export function tokenizeTerminal(input: string, partial = false): TerminalToken[] {
  const tokens: TerminalToken[] = []
  let token: TerminalToken | undefined
  let quote: string | undefined

  for (let index = 0; index < input.length; index++) {
    const char = input[index]!
    if (!quote && /\s/.test(char)) {
      if (token) tokens.push(token)
      token = undefined
      continue
    }
    token ??= { value: '', start: index }
    if (char === quote) {
      quote = undefined
    } else if (!quote && (char === '"' || char === '\'')) {
      quote = char
    } else if (char === '\\' && quote !== '\'' && input[index + 1] && /[\s'"\\]/.test(input[index + 1]!)) {
      token.value += input[++index]
    } else {
      token.value += char
    }
  }
  if (quote && !partial) throw new DesktopFileSystemError('INVALID_PATH', 'Unclosed quote')
  if (token) tokens.push(token)
  else if (partial && tokens.length) tokens.push({ value: '', start: input.length })
  return tokens
}

/** ドライブ ID を優先し、曖昧な表示名は利用者に解決を求める。 */
export function findTerminalDrive(drives: FileSystemMount[], query: string): FileSystemMount {
  const byId = drives.find(drive => drive.id === query)
  if (byId) return byId
  const names = drives.filter(drive => drive.name === query)
  if (names.length > 1) throw new DesktopFileSystemError('AMBIGUOUS_MOUNT', 'Drive name is ambiguous', query)
  if (!names[0]) throw new DesktopFileSystemError('NO_MOUNT', 'Drive not found', query)
  return names[0]
}

/** 現在地または明示されたドライブを基準にコマンド引数を解決する。 */
export function terminalFileRef(raw: string, current: FileRef, drives: FileSystemMount[]): FileRef {
  if (!raw.trim()) throw new DesktopFileSystemError('INVALID_PATH', 'A non-blank path is required', raw)
  const split = raw.indexOf(':/')
  if (split > 0 && !raw.slice(0, split).includes('/')) {
    return { mountId: findTerminalDrive(drives, raw.slice(0, split)).id, path: resolveFsPath('/', raw.slice(split + 1)) }
  }
  return { mountId: current.mountId, path: resolveFsPath(current.path, raw) }
}

/** 補完結果を、次の解析で同じパスになるように引用する。 */
export function quoteTerminal(value: string): string {
  return /[\s'"\\]/.test(value) ? `"${value.replace(/[\\"]/g, '\\$&')}"` : value
}

/** cp と mv の先頭オプションを解析する。 */
export function transferTerminalArgs(args: string[]): { paths: string[], overwrite: boolean } {
  let index = 0
  let overwrite = false
  while (args[index] === '-f') {
    overwrite = true
    index += 1
  }
  if (args[index] === '--') index += 1
  return { paths: args.slice(index), overwrite }
}

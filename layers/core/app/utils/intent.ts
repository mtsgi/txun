import type { AppMeta } from '../stores/desktop'
import { basenameFsPath } from './filesystem-path'
import type { FileRef } from './filesystem-types'

/** 標準 Action と Layer が独自に宣言する Action。 */
export type IntentAction = 'open' | 'view' | 'edit' | 'play' | (string & Record<never, never>)

/** アプリ間で受け渡すデータ。ストレージ上のデータには明示的な参照を使う。 */
export type IntentData
  = | { kind: 'file', ref: FileRef, mime?: string }
    | { kind: 'directory', ref: FileRef }
    | { kind: 'text', text: string }
    | { kind: 'url', url: string }

/** 同じ Action で処理する、入力順の対象。 */
export interface Intent {
  action: IntentAction
  items: readonly IntentData[]
}

/** URL 形式 Intent の照合条件。スキームは必須とし、ホスト・パス接頭辞で絞り込める。 */
export interface IntentUrlPattern {
  /** URL スキーム（例: `'txun'`, `'https'`, `'http'`）。末尾の `:` は省略可。 */
  scheme: string
  /** URL ホスト（任意・大文字小文字を区別しない。例: `'docs'`）。 */
  host?: string
  /** パス接頭辞（任意・セグメント境界で照合。例: `'/guide'`）。 */
  pathPrefix?: string
}

/** AppMeta で宣言する受信能力と起動方針。形式条件は選択的に評価する。 */
export interface IntentRule {
  actions: readonly IntentAction[]
  kind: IntentData['kind']
  filenames?: readonly string[]
  extensions?: readonly string[]
  /** 同じ拡張子を複数アプリで扱う場合に、指定 MIME を優先する。 */
  extensionMimeTypes?: readonly string[]
  mimeTypes?: readonly string[]
  /** URL データの照合条件（スキーム、ホスト、パス接頭辞）。 */
  urlPatterns?: readonly IntentUrlPattern[]
  priority?: number
  window: 'new' | 'reuse'
  batch?: boolean
}

/** 既定アプリを識別する Action と形式。 */
export interface IntentKey {
  action: IntentAction
  kind: IntentData['kind']
  format: 'filename' | 'extension' | 'mime' | 'url' | 'kind'
  value: string
}

/** 一つの既定アプリ設定。 */
export interface IntentDefault {
  key: IntentKey
  appId: string
}

/** 形式検索・設定画面で使用する候補と一致度。 */
export interface IntentCandidate {
  app: AppMeta
  rule: IntentRule
  specificity: number
  priority: number
}

/** 入力の配送結果。index が元の対象を指す。 */
export type IntentItemResult
  = | { index: number, status: 'delivered', appId: string, windowId: string }
    | { index: number, status: 'cancelled' | 'no-candidate' }
    | { index: number, status: 'failed', error: unknown }

/** 一括操作全体と、入力順の対象ごとの受け渡し結果。 */
export interface IntentDispatchResult {
  status: IntentItemResult['status']
  items: IntentItemResult[]
  preferenceError?: unknown
}

const URL_SCHEME_RE = /^[a-z][a-z0-9+.-]*$/
const URL_AUTHORITY_PATH_RE = /^([a-z][a-z0-9+.-]*):\/\/([^/]+)(\/.+)$/
const URL_AUTHORITY_HOST_RE = /^([a-z][a-z0-9+.-]*):\/\/([^/]+)$/
const URL_SCHEME_PATH_RE = /^([a-z][a-z0-9+.-]*):(\/.+)$/

/** 正規化した形式の比較と永続化に使う安定した ID。 */
export function intentKeyId(key: IntentKey): string {
  return JSON.stringify([key.action, key.kind, key.format, key.value])
}

/** MIME のパラメーターを除いて正規化する。 */
export function normalizeIntentMime(mime: string): string {
  return mime.split(';', 1)[0]?.trim().toLowerCase() ?? ''
}

function normalizeName(name: string): string {
  return name.normalize('NFC').toLowerCase()
}

function normalizeExtension(extension: string): string {
  return normalizeName(extension.trim().replace(/^\./, ''))
}

function normalizeUrlScheme(scheme: string): string {
  const cleaned = scheme.trim().replace(/:$/, '').toLowerCase()
  return URL_SCHEME_RE.test(cleaned) ? cleaned : ''
}

function normalizeUrlHost(host: string): string {
  return host.trim().toLowerCase()
}

function normalizeUrlPathSegments(pathname: string): string[] {
  return pathname
    .split('/')
    .map(segment => segment.trim().toLowerCase())
    .filter(Boolean)
}

/** URL 照合条件を安定した文字列表現へ正規化する。 */
export function normalizeIntentUrlPattern(pattern: IntentUrlPattern): string {
  const scheme = normalizeUrlScheme(pattern.scheme)
  if (!scheme) return ''
  const host = pattern.host ? normalizeUrlHost(pattern.host) : ''
  const segments = pattern.pathPrefix ? normalizeUrlPathSegments(pattern.pathPrefix) : []
  const path = segments.length > 0 ? `/${segments.join('/')}` : ''
  if (host && path) return `${scheme}://${host}${path}`
  if (host) return `${scheme}://${host}`
  if (path) return `${scheme}:${path}`
  return `${scheme}:`
}

function parseIntentUrlKeys(action: IntentAction, rawUrl: string): IntentKey[] | undefined {
  const trimmed = rawUrl.trim()
  if (!trimmed || !/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return undefined

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return undefined
  }

  const scheme = normalizeUrlScheme(parsed.protocol)
  if (!scheme) return undefined

  const hasAuthority = trimmed.toLowerCase().startsWith(`${scheme}://`)
  const host = normalizeUrlHost(parsed.hostname)
  if (hasAuthority && !host) return undefined

  const segments = normalizeUrlPathSegments(parsed.pathname)
  const keys: IntentKey[] = []
  const pushUrl = (value: string): void => {
    keys.push({ action, kind: 'url', format: 'url', value })
  }

  if (host) {
    for (let i = segments.length; i >= 1; i--) {
      pushUrl(`${scheme}://${host}/${segments.slice(0, i).join('/')}`)
    }
    pushUrl(`${scheme}://${host}`)
  } else if (segments.length > 0) {
    for (let i = segments.length; i >= 1; i--) {
      pushUrl(`${scheme}:/${segments.slice(0, i).join('/')}`)
    }
  }

  pushUrl(`${scheme}:`)
  keys.push({ action, kind: 'url', format: 'kind', value: '' })
  return keys
}

/** 実データに対応し得る既定キーを具体性の高い順に返す。 */
export function intentKeys(action: IntentAction, data: IntentData): IntentKey[] {
  if (data.kind === 'url') {
    return parseIntentUrlKeys(action, data.url) ?? []
  }
  const keys: IntentKey[] = []
  const push = (format: IntentKey['format'], value: string): void => {
    keys.push({ action, kind: data.kind, format, value })
  }
  if (data.kind === 'file') {
    const name = normalizeName(basenameFsPath(data.ref.path))
    const dot = name.lastIndexOf('.')
    if (name) push('filename', name)
    if (dot > 0 && dot < name.length - 1) push('extension', name.slice(dot + 1))
    const mime = normalizeIntentMime(data.mime ?? '')
    const slash = mime.indexOf('/')
    if (slash > 0 && slash < mime.length - 1) {
      push('mime', mime)
      push('mime', mime.slice(0, slash) + '/*')
      push('mime', '*/*')
    }
  }
  push('kind', '')
  return keys
}

/** 宣言した条件を、Settings と候補解決で共有する形式に変換する。 */
export function declaredIntentKeys(action: IntentAction, rule: IntentRule): IntentKey[] {
  const keys: IntentKey[] = []
  const add = (format: IntentKey['format'], values: readonly string[] | undefined, normalize: (value: string) => string): void => {
    for (const value of values ?? []) {
      const normalized = normalize(value)
      if (normalized) keys.push({ action, kind: rule.kind, format, value: normalized })
    }
  }
  add('filename', rule.filenames, normalizeName)
  add('extension', rule.extensions, normalizeExtension)
  add('mime', rule.mimeTypes, normalizeIntentMime)
  for (const pattern of rule.urlPatterns ?? []) {
    const normalized = normalizeIntentUrlPattern(pattern)
    if (normalized) keys.push({ action, kind: rule.kind, format: 'url', value: normalized })
  }
  if (!rule.filenames?.length && !rule.extensions?.length && !rule.mimeTypes?.length && !rule.urlPatterns?.length) {
    keys.push({ action, kind: rule.kind, format: 'kind', value: '' })
  }
  return keys
}

/** MIME の宣言から設定用のカテゴリを導出する。受信能力の宣言には使用しない。 */
export function intentMimeCategory(key: IntentKey): IntentKey | undefined {
  if (key.format !== 'mime' || key.value.includes('*')) return
  const slash = key.value.indexOf('/')
  if (slash > 0 && slash < key.value.length - 1) {
    return { ...key, value: key.value.slice(0, slash) + '/*' }
  }
}

function urlSpecificityFor(value: string): number {
  const authorityPath = URL_AUTHORITY_PATH_RE.exec(value)
  if (authorityPath?.[3]) {
    const depth = normalizeUrlPathSegments(authorityPath[3]).length
    return 5 + Math.min(depth, 50) * 0.01
  }
  if (URL_AUTHORITY_HOST_RE.test(value)) return 4
  const schemePath = URL_SCHEME_PATH_RE.exec(value)
  if (schemePath?.[2]) {
    const depth = normalizeUrlPathSegments(schemePath[2]).length
    return 3.5 + Math.min(depth, 50) * 0.01
  }
  return 3
}

function specificityFor(key: IntentKey, preferExtension: boolean): number {
  switch (key.format) {
    case 'filename': return 5
    // 曖昧な拡張子は MIME が一致しない場合、MIME より下で種別一般より上に置く。
    case 'extension': return preferExtension ? 4 : 1.5
    case 'mime': return key.value.includes('*') ? 2 : 3
    case 'url': return urlSpecificityFor(key.value)
    case 'kind': return 1
  }
}

function compareMatch(left: IntentCandidate, right: IntentCandidate): number {
  return right.specificity - left.specificity || right.priority - left.priority
}

/** 同一 Action・種別の候補を返す。specificity 0 は明示選択できるその他のアプリ。 */
export function resolveIntentCandidates(apps: readonly AppMeta[], keys: readonly IntentKey[]): IntentCandidate[] {
  const target = keys[0]
  if (!target) return []
  const ids = new Set(keys.map(intentKeyId))
  const candidates: IntentCandidate[] = []
  for (const app of apps) {
    let best: IntentCandidate | undefined
    for (const rule of app.intents ?? []) {
      if (rule.kind !== target.kind || !rule.actions.includes(target.action)) continue
      const preferExtension = !rule.extensionMimeTypes?.length || rule.extensionMimeTypes.some(mime =>
        ids.has(intentKeyId({ action: target.action, kind: target.kind, format: 'mime', value: normalizeIntentMime(mime) })))
      const specificity = Math.max(0, ...declaredIntentKeys(target.action, rule)
        .filter(key => ids.has(intentKeyId(key)))
        .map(key => specificityFor(key, preferExtension)))
      // URL パターンを明示宣言したアプリは一致しないスキーム・ホストの候補に出さない。
      if (rule.kind === 'url' && rule.urlPatterns?.length && specificity === 0) continue
      const candidate = { app, rule, specificity, priority: rule.priority ?? 0 }
      if (!best || compareMatch(candidate, best) < 0) best = candidate
    }
    if (best) candidates.push(best)
  }
  return candidates.sort((a, b) => compareMatch(a, b) || a.app.id.localeCompare(b.app.id))
}

/** 既定設定か単独首位の候補を返す。同順位は UI で解決する。 */
export function preferredIntentCandidate(
  candidates: readonly IntentCandidate[], keys: readonly IntentKey[], defaults: readonly IntentDefault[]
): IntentCandidate | undefined {
  for (const key of keys) {
    const appId = defaults.find(entry => intentKeyId(entry.key) === intentKeyId(key))?.appId
    const candidate = candidates.find(entry => entry.app.id === appId)
    if (candidate) return candidate
  }
  const [first, second] = candidates
  if (first?.specificity && (!second || compareMatch(first, second) !== 0)) return first
}

/** 「常に使用」の保存形式を選ぶ。 */
export function defaultIntentKey(
  keys: readonly IntentKey[], candidates: readonly IntentCandidate[], defaults: readonly IntentDefault[]
): IntentKey | undefined {
  if (keys[0]?.kind === 'url') {
    const defaultIds = new Set(defaults.map(entry => intentKeyId(entry.key)))
    const declaredIds = new Set<string>()
    for (const candidate of candidates) {
      for (const declared of declaredIntentKeys(keys[0].action, candidate.rule)) {
        declaredIds.add(intentKeyId(declared))
      }
    }
    const matched = keys.find(key => key.format === 'url' && (declaredIds.has(intentKeyId(key)) || defaultIds.has(intentKeyId(key))))
    if (matched) return matched
    const hostKey = keys.find(key => key.format === 'url' && URL_AUTHORITY_HOST_RE.test(key.value))
    if (hostKey) return hostKey
    const schemeKey = keys.find(key => key.format === 'url' && key.value.endsWith(':'))
    return schemeKey ?? keys[0]
  }
  const filename = keys.find(key => key.format === 'filename')
  const extension = keys.find(key => key.format === 'extension')
  if (filename && (
    !extension
    || candidates.some(({ app }) => app.intents?.some(rule =>
      rule.kind === filename.kind && rule.actions.includes(filename.action)
      && rule.filenames?.some(name => normalizeName(name) === filename.value)))
    || defaults.some(entry => intentKeyId(entry.key) === intentKeyId(filename))
  )) return filename
  return extension ?? keys[0]
}

/** 形式を一覧・選択画面に表示するための文字列。 */
export function intentFormatLabel(key: IntentKey): string {
  return key.format === 'extension' ? `.${key.value}` : key.value
}

/** 設定画面の形式について、比較に使える上位・下位の条件を生成する。 */
export function matchingIntentKeys(key: IntentKey): IntentKey[] {
  const keys = [key]
  if (key.format === 'filename') {
    const dot = key.value.lastIndexOf('.')
    if (dot > 0 && dot < key.value.length - 1) keys.push({ ...key, format: 'extension', value: key.value.slice(dot + 1) })
  }
  if (key.format === 'mime') {
    const family = key.value.split('/')[0]
    if (family && !key.value.includes('*')) keys.push({ ...key, value: family + '/*' })
    if (key.value !== '*/*') keys.push({ ...key, value: '*/*' })
  }
  if (key.format === 'url') {
    const authorityPath = URL_AUTHORITY_PATH_RE.exec(key.value)
    if (authorityPath?.[1] && authorityPath[2] && authorityPath[3]) {
      const scheme = authorityPath[1]
      const host = authorityPath[2]
      const segments = normalizeUrlPathSegments(authorityPath[3])
      for (let i = segments.length - 1; i >= 1; i--) {
        keys.push({ ...key, value: `${scheme}://${host}/${segments.slice(0, i).join('/')}` })
      }
      keys.push({ ...key, value: `${scheme}://${host}` })
      keys.push({ ...key, value: `${scheme}:` })
    } else {
      const authorityHost = URL_AUTHORITY_HOST_RE.exec(key.value)
      if (authorityHost?.[1]) {
        keys.push({ ...key, value: `${authorityHost[1]}:` })
      } else {
        const schemePath = URL_SCHEME_PATH_RE.exec(key.value)
        if (schemePath?.[1] && schemePath[2]) {
          const scheme = schemePath[1]
          const segments = normalizeUrlPathSegments(schemePath[2])
          for (let i = segments.length - 1; i >= 1; i--) {
            keys.push({ ...key, value: `${scheme}:/${segments.slice(0, i).join('/')}` })
          }
          keys.push({ ...key, value: `${scheme}:` })
        }
      }
    }
  }
  if (key.format !== 'kind') keys.push({ ...key, format: 'kind', value: '' })
  return keys
}

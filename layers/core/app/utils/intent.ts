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

/** URL のスキーム・ホスト・パス境界を照合する条件。 */
export interface IntentUrlCondition {
  scheme: string
  host?: string
  /** ホストを宣言した条件に指定できる、大文字小文字を区別するパス接頭辞。 */
  pathPrefix?: string
}

/** AppMeta で宣言する受信能力と起動方針。形式条件は選択的に評価する。 */
export interface IntentRule {
  actions: readonly IntentAction[]
  kind: IntentData['kind']
  urls?: readonly IntentUrlCondition[]
  filenames?: readonly string[]
  extensions?: readonly string[]
  /** 同じ拡張子を複数アプリで扱う場合に、指定 MIME を優先する。 */
  extensionMimeTypes?: readonly string[]
  mimeTypes?: readonly string[]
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

/** 拡張子の先頭のドットを外して比較用に正規化する。 */
export function normalizeIntentExtension(extension: string): string {
  return normalizeName(extension.trim().replace(/^\./, ''))
}

/** ファイル名の末尾に明示された拡張子を返す。 */
export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 && dot < name.length - 1 ? normalizeName(name.slice(dot + 1)) : ''
}

function isWebScheme(scheme: string): boolean {
  return scheme === 'http:' || scheme === 'https:'
}

/** URL のパス階層から、関連付けのキー候補を具体性の高い順に返す。 */
function urlFormats(scheme: string, host: string, path: string): string[] {
  if (!host) return [scheme]
  const authority = `${scheme}//${host}`
  const normalizedPath = path.replace(/^\/|\/+$/g, '')
  const parts = normalizedPath ? normalizedPath.split('/') : []
  const prefixes = parts.map((_, index) => `${authority}/${parts.slice(0, index + 1).join('/')}`)
  return [...prefixes.reverse(), authority, scheme]
}

function declaredUrlFormat({ scheme, host, pathPrefix }: IntentUrlCondition): string | undefined {
  const protocol = scheme.trim().toLowerCase().replace(/:$/, '') + ':'
  if (!/^[a-z][a-z\d+.-]*:$/.test(protocol)) return
  if (!host) return pathPrefix === undefined ? protocol : undefined
  if (/[%@/?#\\\s]/.test(host) || (pathPrefix !== undefined && (!pathPrefix.startsWith('/') || /[?#\\]/.test(pathPrefix)))) return
  try {
    const url = new URL(`https://${host}${pathPrefix ?? '/'}`)
    if (url.port) return
    return urlFormats(protocol, url.hostname.toLowerCase(), url.pathname)[0]
  } catch {
    return
  }
}

/** 実データに対応し得る既定キーを具体性の高い順に返す。 */
export function intentKeys(action: IntentAction, data: IntentData): IntentKey[] {
  const keys: IntentKey[] = []
  const push = (format: IntentKey['format'], value: string): void => {
    keys.push({ action, kind: data.kind, format, value })
  }
  if (data.kind === 'url') {
    try {
      const url = new URL(data.url)
      if (!isWebScheme(url.protocol) && /[\s\\]/.test(data.url)) return []
      for (const value of urlFormats(url.protocol, url.hostname.toLowerCase(), url.pathname)) push('url', value)
      // 既存の URL 種別の設定は通常の Web URL に引き続き適用する。
      if (isWebScheme(url.protocol)) push('kind', '')
    } catch {
      return []
    }
    return keys
  }
  if (data.kind === 'file') {
    const name = normalizeName(basenameFsPath(data.ref.path))
    const extension = fileExtension(name)
    if (name) push('filename', name)
    if (extension) push('extension', extension)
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
  if (rule.kind === 'url' && rule.urls?.length) {
    for (const condition of rule.urls) {
      const value = declaredUrlFormat(condition)
      if (value) keys.push({ action, kind: 'url', format: 'url', value })
    }
    return keys
  }
  add('filename', rule.filenames, normalizeName)
  add('extension', rule.extensions, normalizeIntentExtension)
  add('mime', rule.mimeTypes, normalizeIntentMime)
  if (!rule.filenames?.length && !rule.extensions?.length && !rule.mimeTypes?.length) {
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

function specificityFor(key: IntentKey, preferExtension: boolean): number {
  switch (key.format) {
    case 'filename': return 5
    // 曖昧な拡張子は MIME が一致しない場合、MIME より下で種別一般より上に置く。
    case 'extension': return preferExtension ? 4 : 1.5
    case 'mime': return key.value.includes('*') ? 2 : 3
    case 'url': return 2 + (key.value.match(/\//g)?.length ?? 0)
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
      if (target.kind === 'url' && specificity === 0) continue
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
  const target = keys[0]
  if (target?.kind === 'url') {
    const declared = new Set(candidates.flatMap(candidate => declaredIntentKeys(target.action, candidate.rule).map(intentKeyId)))
    return keys.find(key => declared.has(intentKeyId(key)))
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
  if (key.format === 'url') {
    const match = /^([a-z][a-z\d+.-]*:)(?:\/\/([^/]+)(.*))?$/i.exec(key.value)
    const scheme = match?.[1]
    if (!scheme) return []
    const related = urlFormats(scheme, match[2] ?? '', match[3] ?? '').map(value => ({ ...key, value }))
    if (isWebScheme(scheme)) related.push({ ...key, format: 'kind', value: '' })
    return related
  }
  if (key.format === 'filename') {
    const dot = key.value.lastIndexOf('.')
    if (dot > 0 && dot < key.value.length - 1) keys.push({ ...key, format: 'extension', value: key.value.slice(dot + 1) })
  }
  if (key.format === 'mime') {
    const family = key.value.split('/')[0]
    if (family && !key.value.includes('*')) keys.push({ ...key, value: family + '/*' })
    if (key.value !== '*/*') keys.push({ ...key, value: '*/*' })
  }
  if (key.format !== 'kind') keys.push({ ...key, format: 'kind', value: '' })
  return keys
}

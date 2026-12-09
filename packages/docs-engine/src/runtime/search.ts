import type { DocsSearchEntry, DocsSearchIndex, DocsSearchResult } from './types'

const KATAKANA_RE = /[\u30A1-\u30F6]/g
const CJK_CHAR_RE = /[\u3040-\u309F\u30A0-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/
const WORD_SPLIT_RE = /[^a-z0-9\u3040-\u309F\u30A0-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]+/i

/** カタカナをひらがなへ正規化し、NFKC + 小文字化する。 */
export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(KATAKANA_RE, char => String.fromCharCode(char.charCodeAt(0) - 0x60))
}

/** camelCase / PascalCase の結合形と分割形の両方から検索トークンを生成する。 */
export function tokenizeSearchText(input: string): string[] {
  const unsplit = normalizeSearchText(input)
  const expanded = input.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  const normalized = normalizeSearchText(expanded)
  const rawTokens = [
    ...unsplit.split(WORD_SPLIT_RE).filter(Boolean),
    ...normalized.split(WORD_SPLIT_RE).filter(Boolean)
  ]
  const tokens = new Set<string>()

  for (const token of rawTokens) {
    tokens.add(token)
    if (CJK_CHAR_RE.test(token)) {
      const chars = Array.from(token)
      if (chars.length === 1) {
        tokens.add(token)
      } else {
        for (let i = 0; i < chars.length - 1; i++) {
          const pair = `${chars[i] ?? ''}${chars[i + 1] ?? ''}`
          if (pair.length === 2) tokens.add(pair)
        }
      }
    }
  }

  return Array.from(tokens)
}

/** 上限付き Damerau-Levenshtein 編集距離を計算する。 */
export function boundedEditDistance(a: string, b: string, maxDistance: number): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > maxDistance) return maxDistance + 1

  const lenA = a.length
  const lenB = b.length
  const prev2 = new Array<number>(lenB + 1).fill(0)
  const prev1 = new Array<number>(lenB + 1).fill(0)
  const curr = new Array<number>(lenB + 1).fill(0)

  for (let j = 0; j <= lenB; j++) prev1[j] = j

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i
    let rowMin = i
    const charA = a[i - 1]
    for (let j = 1; j <= lenB; j++) {
      const charB = b[j - 1]
      const cost = charA === charB ? 0 : 1
      let value = Math.min(
        (prev1[j] ?? maxDistance + 1) + 1,
        (curr[j - 1] ?? maxDistance + 1) + 1,
        (prev1[j - 1] ?? maxDistance + 1) + cost
      )
      if (i > 1 && j > 1 && charA === b[j - 2] && a[i - 2] === charB) {
        value = Math.min(value, (prev2[j - 2] ?? maxDistance + 1) + cost)
      }
      curr[j] = value
      if (value < rowMin) rowMin = value
    }
    if (rowMin > maxDistance) return maxDistance + 1
    for (let j = 0; j <= lenB; j++) {
      prev2[j] = prev1[j] ?? 0
      prev1[j] = curr[j] ?? 0
    }
  }

  return prev1[lenB] ?? maxDistance + 1
}

function isSubsequence(needle: string, haystack: string): boolean {
  if (needle.length < 3 || needle.length > haystack.length) return false
  let ni = 0
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
    if (haystack[hi] === needle[ni]) ni++
  }
  return ni === needle.length
}

function scoreField(
  fieldRaw: string,
  queryNormalized: string,
  queryParts: readonly string[],
  weight: number
): number {
  if (!fieldRaw) return 0
  const fieldNorm = normalizeSearchText(fieldRaw)
  if (!fieldNorm) return 0

  let score = 0

  // 完全一致・前方一致・部分一致
  if (fieldNorm === queryNormalized) {
    score += weight * 3.2
  } else if (fieldNorm.startsWith(queryNormalized)) {
    score += weight * 2.2
  } else if (fieldNorm.includes(queryNormalized)) {
    score += weight * 1.5
  }

  const fieldTokens = tokenizeSearchText(fieldRaw)

  for (const part of queryParts) {
    if (!part) continue
    if (fieldNorm.includes(part)) {
      score += weight * 0.9
      continue
    }

    if (CJK_CHAR_RE.test(part)) {
      const bigrams = tokenizeSearchText(part).filter(t => t.length >= 2)
      if (bigrams.length > 0) {
        let hits = 0
        for (const gram of bigrams) {
          if (fieldNorm.includes(gram)) hits++
        }
        const ratio = hits / bigrams.length
        if (ratio >= 0.5) {
          score += weight * 0.65 * ratio
        }
      }
      continue
    }

    // 英語・識別子の曖昧検索（タイポ許容・部分列一致）
    if (part.length >= 3) {
      const maxDist = part.length >= 6 ? 2 : 1
      let bestFuzzy = 0
      for (const token of fieldTokens) {
        if (CJK_CHAR_RE.test(token)) continue
        if (token.startsWith(part)) {
          bestFuzzy = Math.max(bestFuzzy, weight * 0.8)
          break
        }
        const dist = boundedEditDistance(part, token, maxDist)
        if (dist <= maxDist) {
          const factor = dist === 1 ? 0.65 : 0.42
          bestFuzzy = Math.max(bestFuzzy, weight * factor)
        } else if (part.length >= 4 && isSubsequence(part, token)) {
          bestFuzzy = Math.max(bestFuzzy, weight * 0.35)
        }
      }
      score += bestFuzzy
    }
  }

  return score
}

function buildSnippet(entry: DocsSearchEntry, queryNormalized: string, queryParts: readonly string[]): string {
  const source = entry.body.trim()
  if (!source) return entry.heading || entry.pageTitle

  const normalized = normalizeSearchText(source)
  let matchIndex = normalized.indexOf(queryNormalized)
  if (matchIndex === -1) {
    for (const part of queryParts) {
      const idx = normalized.indexOf(part)
      if (idx !== -1) {
        matchIndex = idx
        break
      }
    }
  }

  const maxLen = 140
  if (matchIndex === -1) {
    return source.length > maxLen ? `${source.slice(0, maxLen).trimEnd()}…` : source
  }

  const start = Math.max(0, matchIndex - 42)
  const end = Math.min(source.length, start + maxLen)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < source.length ? '…' : ''
  return `${prefix}${source.slice(start, end).trim()}${suffix}`
}

/** 検索インデックスから関連度順にドキュメント・見出し・API シンボルを検索する。 */
export function searchDocs(
  index: DocsSearchIndex,
  rawQuery: string,
  options: { limit?: number } = {}
): DocsSearchResult[] {
  const trimmed = rawQuery.trim()
  if (!trimmed) return []

  const limit = options.limit ?? 20
  const queryNormalized = normalizeSearchText(trimmed)
  const queryParts = queryNormalized
    .split(/\s+/)
    .map(part => part.trim())
    .filter(Boolean)

  if (!queryParts.length) return []

  const results: DocsSearchResult[] = []

  for (const entry of index.entries) {
    const matchedIn: DocsSearchResult['matchedIn'] = []
    let totalScore = 0

    if (entry.apiSymbol) {
      const apiScore = scoreField(entry.apiSymbol, queryNormalized, queryParts, 12)
      if (apiScore > 0) {
        totalScore += apiScore
        matchedIn.push('api')
      }
    }

    const titleScore = scoreField(entry.pageTitle, queryNormalized, queryParts, 7)
    if (titleScore > 0) {
      totalScore += titleScore
      matchedIn.push('title')
    }

    const headingScore = scoreField(entry.heading, queryNormalized, queryParts, 6)
    if (headingScore > 0) {
      totalScore += headingScore
      matchedIn.push('heading')
    }

    if (entry.keywords.length > 0) {
      const keywordScore = scoreField(entry.keywords.join(' '), queryNormalized, queryParts, 3.5)
      if (keywordScore > 0) {
        totalScore += keywordScore
        matchedIn.push('keywords')
      }
    }

    const bodyScore = scoreField(entry.body, queryNormalized, queryParts, 1.8)
    if (bodyScore > 0) {
      totalScore += bodyScore
      matchedIn.push('body')
    }

    // 複数語クエリは全語ヒットを優遇する。
    if (totalScore > 0 && queryParts.length > 1) {
      const combined = normalizeSearchText(
        `${entry.apiSymbol ?? ''} ${entry.pageTitle} ${entry.heading} ${entry.keywords.join(' ')} ${entry.body}`
      )
      const allPresent = queryParts.every(part => combined.includes(part))
      if (allPresent) totalScore *= 1.35
    }

    if (totalScore > 0) {
      results.push({
        entry,
        score: Math.round(totalScore * 100) / 100,
        snippet: buildSnippet(entry, queryNormalized, queryParts),
        matchedIn
      })
    }
  }

  return results
    .sort((a, b) => b.score - a.score || a.entry.pageId.localeCompare(b.entry.pageId) || a.entry.anchor.localeCompare(b.entry.anchor))
    .slice(0, limit)
}

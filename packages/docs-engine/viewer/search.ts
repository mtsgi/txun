import MiniSearch from 'minisearch'
import type { DocsLocation } from './types.ts'

/** 検索結果とインデックスに格納する一見出し分の文書。 */
export interface DocsSearchRecord extends DocsLocation {
  id: number
  title: string
  heading: string
  body: string
  api: string
}

const japanese = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const segmenter = new Intl.Segmenter('ja', { granularity: 'word' })

function normalize(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, char => String.fromCharCode(char.charCodeAt(0) - 96))
}

function tokenize(text: string, isQuery = false): string[] {
  const tokens = new Set<string>()
  const words = normalize(text).match(/[\p{L}\p{N}_]+/gu) ?? []
  for (const word of words) {
    if (!japanese.test(word)) {
      tokens.add(word)
      continue
    }
    for (const segment of segmenter.segment(word)) {
      if (segment.isWordLike) tokens.add(segment.segment)
    }
    const chars = Array.from(word)
    for (const [index, char] of chars.entries()) {
      const next = chars[index + 1]
      if (!isQuery || chars.length === 1) tokens.add(char)
      if (next) tokens.add(char + next)
    }
  }
  return [...tokens]
}

const options = {
  fields: ['title', 'heading', 'body', 'api'],
  storeFields: ['pageId', 'anchor', 'title', 'heading'],
  tokenize: (text: string) => tokenize(text)
}

/** ビルド時にその言語の見出し別インデックスを生成する。 */
export function buildDocsSearch(records: DocsSearchRecord[]): string {
  const index = new MiniSearch<DocsSearchRecord>(options)
  index.addAll(records)
  return JSON.stringify(index)
}

/** 生成済みインデックスから関連度順の結果を返す。 */
export function loadDocsSearch(serialized: string): (query: string) => Array<DocsLocation & { title: string, heading: string }> {
  const index = MiniSearch.loadJSON<DocsSearchRecord>(serialized, options)
  return (query) => {
    const terms = tokenize(query, true)
    if (!terms.length) return []
    return index.search(query, {
      tokenize: () => terms,
      boost: { api: 5, title: 4, heading: 3 },
      prefix: term => /^[a-z\d_]{3,}$/i.test(term),
      fuzzy: term => term.length >= 4 ? 0.2 : false
    }).slice(0, 20).map(result => ({
      pageId: String(result.pageId),
      ...(typeof result.anchor === 'string' ? { anchor: result.anchor } : {}),
      title: String(result.title),
      heading: String(result.heading)
    }))
  }
}

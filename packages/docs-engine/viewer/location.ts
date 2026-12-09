import type { DocsLocation } from './types.ts'

const slug = '[a-z0-9]+(?:-[a-z0-9]+)*'
const pagePattern = new RegExp(`^${slug}(?:/${slug})*$`)
const anchorPattern = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/

/** URL に共通の ASCII ID の形式を検証する。 */
export function isDocsPageId(value: string): boolean {
  return pagePattern.test(value)
}

/** 見出しアンカーの形式を検証する。 */
export function isDocsAnchor(value: string): boolean {
  return anchorPattern.test(value)
}

/** 外部遷移を伴わず、正規の Docs Intent URL から目的地を読む。 */
export function readDocsIntentUrl(value: string): DocsLocation | undefined {
  const match = /^txun:\/\/docs\/([^?#]+)(?:#([^#]+))?$/i.exec(value)
  if (!match?.[1]) return
  try {
    const pageId = match[1].split('/').map(part => decodeURIComponent(part)).join('/')
    const anchor = match[2] === undefined ? undefined : decodeURIComponent(match[2])
    if (/%2f|%5c/i.test(match[1]) || !isDocsPageId(pageId) || (anchor !== undefined && !isDocsAnchor(anchor))) return
    return anchor ? { pageId, anchor } : { pageId }
  } catch {
    return
  }
}

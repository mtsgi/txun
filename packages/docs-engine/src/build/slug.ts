/**
 * GitHub Flavored Markdown 互換の見出しスラッグを生成する。
 * ASCII 英数字・日本語文字・ハイフン・アンダースコアを保持し、空白を `-` に置換する。
 */
export function githubSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[`*_~[\]()'".,:;!?/\\@#$%^&+=|{}<>「」『』【】（）・、。：；！？]/g, '')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** ページ内での重複見出しに GitHub 方式の `-1`, `-2` サフィックスを付与する。 */
export class HeadingSlugger {
  private readonly counts = new Map<string, number>()

  /** 指定テキストまたは明示 ID から一意なアンカー ID を返す。 */
  slug(text: string, explicitId?: string): string {
    const base = (explicitId?.trim() || githubSlug(text) || 'section').toLowerCase()
    const seen = this.counts.get(base) ?? 0
    this.counts.set(base, seen + 1)
    return seen === 0 ? base : `${base}-${seen}`
  }
}

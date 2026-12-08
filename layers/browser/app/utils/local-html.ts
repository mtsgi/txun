const PREVIEW_CSP = [
  'default-src \'none\'',
  'script-src \'unsafe-inline\'',
  'style-src \'unsafe-inline\'',
  'connect-src \'none\'',
  'frame-src \'none\'',
  'form-action \'none\'',
  'base-uri \'none\'',
  'object-src \'none\'',
  'worker-src \'none\''
].join('; ')

const PREFIX = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}"><meta name="referrer" content="no-referrer">`

/** プレビューをアプリの DOM に挿入せず、親フレームの CSP でも外部遷移を遮断する。 */
export function createLocalHtmlPreview(html: string): string {
  const source = (PREFIX + html).replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return `${PREFIX}<style>html,body,iframe{width:100%;height:100%;margin:0;border:0}iframe{display:block}</style>
    <iframe sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="${source}"></iframe>`
}

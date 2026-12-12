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

function prefix(allowScripts: boolean): string {
  const policy = allowScripts ? PREVIEW_CSP : PREVIEW_CSP.replace('script-src \'unsafe-inline\'', 'script-src \'none\'')
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer">`
}

// CSP の webrtc ディレクティブが未実装のブラウザでも、プレビュー文書の生成直後に
// WebRTC の主要な入口を閉じる。別の実行コンテキストではブラウザの隔離に依存する。
const DISABLE_WEBRTC = `<script>
for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'mozRTCPeerConnection']) {
  Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false })
}
</script>`

/** プレビューをアプリの DOM に挿入せず、親フレームの CSP でも外部遷移を遮断する。 */
export function createLocalHtmlPreview(html: string, allowScripts = false): string {
  const header = prefix(allowScripts)
  const source = (header + (allowScripts ? DISABLE_WEBRTC : '') + html).replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return `${header}<style>html,body,iframe{width:100%;height:100%;margin:0;border:0}iframe{display:block}</style>
    <iframe sandbox="${allowScripts ? 'allow-scripts' : ''}" referrerpolicy="no-referrer" srcdoc="${source}"></iframe>`
}

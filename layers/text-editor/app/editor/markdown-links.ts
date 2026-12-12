const blockedProtocols = new Set([
  'javascript:', 'vbscript:', 'data:', 'blob:', 'file:', 'filesystem:',
  'about:', 'chrome:', 'chrome-extension:', 'resource:', 'view-source:'
])

/** Classify absolute URLs before passing them to the Intent broker. */
export function markdownLinkKind(href: string): 'relative' | 'url' | 'blocked' {
  try {
    return blockedProtocols.has(new URL(href).protocol) ? 'blocked' : 'url'
  } catch {
    return 'relative'
  }
}

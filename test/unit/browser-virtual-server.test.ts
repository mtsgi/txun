import { describe, expect, it } from 'vitest'
import { VirtualSiteServer } from '../../layers/browser/app/runtime/virtual-server'
import { isExplicitAssetPath, mimeTypeForPath } from '../../layers/browser/app/utils/mime'
import { numberedDownloadFilename } from '../../layers/browser/app/utils/path-security'
import type { SitePermissions } from '../../layers/browser/app/types/site'

function createMemoryReader(files: Record<string, string | Uint8Array>) {
  const dirs = new Set<string>(['/'])
  for (const fullPath of Object.keys(files)) {
    const parts = fullPath.split('/').filter(Boolean)
    let cur = ''
    for (let i = 0; i < parts.length - 1; i++) {
      cur += `/${parts[i]}`
      dirs.add(cur)
    }
  }
  return {
    stat: async (ref: { mountId: string, path: string }) => {
      if (ref.path in files) {
        return { ...ref, name: ref.path.split('/').pop() || '', kind: 'file' as const }
      }
      if (dirs.has(ref.path)) {
        return { ...ref, name: ref.path.split('/').pop() || '', kind: 'directory' as const }
      }
      return null
    },
    readFileBlob: async (ref: { mountId: string, path: string }) => {
      const value = files[ref.path]
      if (value === undefined) throw new Error(`ENOENT: ${ref.path}`)
      return new Blob([value as BlobPart], { type: mimeTypeForPath(ref.path) })
    }
  }
}

const allowPerms: SitePermissions = {
  siteId: 'local:txunos-default:/site-a',
  kind: 'local',
  javascript: true,
  localFetch: true,
  allowedOrigins: [],
  camera: 'block',
  microphone: 'block',
  updatedAt: 0
}

describe('VirtualSiteServer', () => {
  it('resolves directory index.html, accurate MIME types, and 404s in static mode', async () => {
    const reader = createMemoryReader({
      '/site-a/index.html': '<!doctype html><html><head><title>Home</title></head><body><h1>Hi</h1></body></html>',
      '/site-a/sub/index.html': '<h1>Sub</h1>',
      '/site-a/data.json': '{"ok":true}',
      '/site-b/secret.txt': 'TOP SECRET'
    })
    const server = new VirtualSiteServer(reader)
    const session = server.createSession({
      siteId: 'local:txunos-default:/site-a',
      rootRef: { mountId: 'txunos-default', path: '/site-a' },
      entryPage: '/index.html',
      mode: 'static',
      permissionGeneration: 1
    })

    const rootRes = await server.handleRequest({ sessionId: session.sessionId, method: 'GET', rawPath: '/', isNavigation: true }, 1)
    expect(rootRes.status).toBe(200)
    expect(rootRes.resolvedPath).toBe('/index.html')
    expect(rootRes.mime).toBe('text/html; charset=utf-8')

    const subRes = await server.handleRequest({ sessionId: session.sessionId, method: 'GET', rawPath: '/sub/', isNavigation: true }, 1)
    expect(subRes.status).toBe(200)
    expect(subRes.resolvedPath).toBe('/sub/index.html')

    const jsonRes = await server.handleRequest({ sessionId: session.sessionId, method: 'GET', rawPath: '/data.json' }, 1)
    expect(jsonRes.status).toBe(200)
    expect(jsonRes.mime).toBe('application/json; charset=utf-8')

    const missing = await server.handleRequest({ sessionId: session.sessionId, method: 'GET', rawPath: '/missing', isNavigation: true }, 1)
    expect(missing.status).toBe(404)

    // Cross-project access attempt must be forbidden
    const escape = await server.handleRequest({ sessionId: session.sessionId, method: 'GET', rawPath: '../site-b/secret.txt' }, 1)
    expect(escape.status).toBe(403)
    expect(escape.errorCode).toBe('FORBIDDEN')
  })

  it('applies SPA HTML fallback strictly to page navigations using the configured entryPage and anchors relative assets to the entry HTML', async () => {
    const reader = createMemoryReader({
      '/spa/app/shell.html': '<!doctype html><html><head><title>Custom SPA Shell</title><link rel="stylesheet" href="./theme.css"></head><body><img src="./logo.png"><div id="app"></div><script type="module" src="./entry.js"></script></body></html>',
      '/spa/app/theme.css': 'body { color: #111; }',
      '/spa/app/logo.png': new Uint8Array([137, 80, 78, 71]),
      '/spa/app/entry.js': 'import { label } from "./chunk.js"; console.log(label);',
      '/spa/app/chunk.js': 'export const label = "SPA-OK";'
    })
    const server = new VirtualSiteServer(reader)
    const session = server.createSession({
      siteId: 'local:txunos-default:/spa',
      rootRef: { mountId: 'txunos-default', path: '/spa' },
      entryPage: '/app/shell.html',
      mode: 'spa',
      permissionGeneration: 1
    })

    expect(isExplicitAssetPath('/assets/missing.js')).toBe(true)
    expect(isExplicitAssetPath('/assets/logo.png')).toBe(true)
    expect(isExplicitAssetPath('/users/42')).toBe(false)

    // Direct open of a deep virtual route falls back to configured /app/shell.html (NOT /dashboard/settings!)
    const navRes = await server.handleRequest({ sessionId: session.sessionId, method: 'GET', rawPath: '/dashboard/settings', isNavigation: true }, 1)
    expect(navRes.status).toBe(200)
    expect(navRes.isFallbackHtml).toBe(true)
    expect(navRes.resolvedPath).toBe('/app/shell.html')

    // buildPagePayload resolves relative ./theme.css, ./logo.png, ./entry.js relative to /app/shell.html
    const payload = await server.buildPagePayload(session.sessionId, 1, '/dashboard/settings', {
      ...allowPerms,
      siteId: 'local:txunos-default:/spa'
    })
    expect(payload.status).toBe(200)
    expect(payload.isFallbackHtml).toBe(true)
    expect(payload.resolvedPath).toBe('/app/shell.html')
    expect(payload.title).toBe('Custom SPA Shell')
    expect(payload.stylesheets[0]?.css).toContain('color: #111')
    expect(payload.assets.some(a => a.path === '/app/logo.png')).toBe(true)
    expect(Object.keys(payload.modules)).toEqual(expect.arrayContaining([
      '@txun-local/app/entry.js',
      '@txun-local/app/chunk.js'
    ]))

    // Missing explicit assets MUST return 404 even with isNavigation: true
    for (const assetPath of ['/assets/missing.js', '/styles/missing.css', '/img/missing.png', '/api/missing.json', '/fonts/a.woff2']) {
      const assetRes = await server.handleRequest({ sessionId: session.sessionId, method: 'GET', rawPath: assetPath, isNavigation: true }, 1)
      expect(assetRes.status, assetPath).toBe(404)
      expect(assetRes.isFallbackHtml).toBeFalsy()
    }
  })

  it('resolves a directory SPA entryPage to its index.html on virtual route fallback', async () => {
    const reader = createMemoryReader({
      '/spa2/sub/index.html': '<!doctype html><html><head><title>Sub SPA</title></head><body>OK</body></html>'
    })
    const server = new VirtualSiteServer(reader)
    const session = server.createSession({
      siteId: 'local:txunos-default:/spa2',
      rootRef: { mountId: 'txunos-default', path: '/spa2' },
      entryPage: '/sub/',
      mode: 'spa',
      permissionGeneration: 1
    })

    const res = await server.handleRequest({ sessionId: session.sessionId, method: 'GET', rawPath: '/deep/route', isNavigation: true }, 1)
    expect(res.status).toBe(200)
    expect(res.isFallbackHtml).toBe(true)
    expect(res.resolvedPath).toBe('/sub/index.html')
  })

  it('records 403 diagnostics for blocked unpermitted external URLs during HTML parsing', async () => {
    const reader = createMemoryReader({
      '/site-a/index.html': '<!doctype html><html><head><link rel="preload" href="https://blocked.test/p.js"></head><body><img src="https://blocked.test/x.png"></body></html>'
    })
    const server = new VirtualSiteServer(reader)
    const session = server.createSession({
      siteId: 'local:txunos-default:/site-a',
      rootRef: { mountId: 'txunos-default', path: '/site-a' },
      entryPage: '/index.html',
      mode: 'static',
      permissionGeneration: 1
    })

    const payload = await server.buildPagePayload(session.sessionId, 1, '/index.html', allowPerms)
    expect(payload.status).toBe(200)
    expect(payload.diagnostics.some(d => d.status === 403 && d.url.includes('blocked.test'))).toBe(true)
  })

  it('rejects requests immediately after session revocation or permission generation bump', async () => {
    const reader = createMemoryReader({
      '/site-a/index.html': '<h1>Hi</h1>'
    })
    const server = new VirtualSiteServer(reader)
    const session = server.createSession({
      siteId: 'local:txunos-default:/site-a',
      rootRef: { mountId: 'txunos-default', path: '/site-a' },
      entryPage: '/index.html',
      mode: 'static',
      permissionGeneration: 1
    })

    server.updateSessionGeneration('local:txunos-default:/site-a', 2)
    const stale = await server.handleRequest({ sessionId: session.sessionId, method: 'GET', rawPath: '/index.html' }, 1)
    expect(stale.status).toBe(403)
    expect(stale.errorCode).toBe('SESSION_INVALID')

    server.revokeSession(session.sessionId)
    const revoked = await server.handleRequest({ sessionId: session.sessionId, method: 'GET', rawPath: '/index.html' }, 2)
    expect(revoked.status).toBe(403)
  })

  it('builds multi-file page payload with CSS @import, ES Module graph, and circular deps', async () => {
    const reader = createMemoryReader({
      '/site-a/index.html': '<!doctype html><html><head><title>App</title><link rel="stylesheet" href="./style.css"></head><body><div id="root"></div><script type="module" src="./main.js"></script></body></html>',
      '/site-a/style.css': '@import "./theme.css"; body { background: url("./bg.png"); }',
      '/site-a/theme.css': ':root { --fg: #fff; }',
      '/site-a/bg.png': new Uint8Array([137, 80, 78, 71]),
      '/site-a/main.js': 'import { a } from "./a.js"; console.log(a, import.meta.url);',
      '/site-a/a.js': 'import { b } from "./b.js"; export const a = "A" + b;',
      '/site-a/b.js': 'import { a } from "./a.js"; export const b = typeof a === "undefined" ? "B" : "B2";'
    })
    const server = new VirtualSiteServer(reader)
    const session = server.createSession({
      siteId: 'local:txunos-default:/site-a',
      rootRef: { mountId: 'txunos-default', path: '/site-a' },
      entryPage: '/index.html',
      mode: 'static',
      permissionGeneration: 1
    })

    const payload = await server.buildPagePayload(session.sessionId, 1, '/index.html', allowPerms)
    expect(payload.status).toBe(200)
    expect(payload.title).toBe('App')
    expect(payload.stylesheets[0]?.css).toContain('--fg: #fff')
    expect(payload.stylesheets[0]?.css).toContain('__TXUN_CSS_ASSET__')
    expect(payload.assets.some(a => a.path === '/bg.png')).toBe(true)
    expect(Object.keys(payload.modules)).toEqual(expect.arrayContaining([
      '@txun-local/main.js',
      '@txun-local/a.js',
      '@txun-local/b.js'
    ]))
    expect(payload.modules['@txun-local/main.js']).toContain('https://txun.local/main.js')
  })

  it('generates conflict-safe numbered download filenames', () => {
    expect(numberedDownloadFilename('report.pdf', 0)).toBe('report.pdf')
    expect(numberedDownloadFilename('report.pdf', 1)).toBe('report (1).pdf')
    expect(numberedDownloadFilename('report.pdf', 2)).toBe('report (2).pdf')
    expect(numberedDownloadFilename('archive.tar.gz', 1)).toBe('archive.tar (1).gz')
    expect(numberedDownloadFilename('README', 1)).toBe('README (1)')
    expect(numberedDownloadFilename('.env', 1)).toBe('.env (1)')
  })
})

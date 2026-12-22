// @vitest-environment happy-dom
import { parse as parseAcorn } from 'acorn'
import { describe, expect, it, vi } from 'vitest'
import {
  decodeVirtualPathSafely,
  encodeVirtualSegment,
  isPathWithinRoot,
  resolveWithinRoot,
  sanitizeDownloadFilename
} from '../../layers/browser/app/utils/path-security'
import { isSameAsHostOrigin, makeLocalSiteId } from '../../layers/browser/app/utils/address'
import { buildDoubleNestedSandboxSrcdoc, buildSandboxCsp } from '../../layers/browser/app/runtime/sandbox-document'
import { VirtualSiteServer } from '../../layers/browser/app/runtime/virtual-server'
import { SandboxBridgeController } from '../../layers/browser/app/runtime/sandbox-bridge'
import type { SitePermissions } from '../../layers/browser/app/types/site'

function basePermissions(overrides: Partial<SitePermissions> = {}): SitePermissions {
  return {
    siteId: 'local:txunos-default:/sites/demo',
    kind: 'local',
    javascript: true,
    localFetch: true,
    allowedOrigins: [],
    camera: 'block',
    microphone: 'block',
    updatedAt: 0,
    ...overrides
  }
}

describe('Browser path security and root boundary enforcement', () => {
  it('rejects single and double-encoded path traversals, backslashes, and null bytes', () => {
    expect(decodeVirtualPathSafely('/a/b/c.html')).toBe('/a/b/c.html')
    expect(decodeVirtualPathSafely('/%2e%2e/secret.txt')).toBeNull()
    expect(decodeVirtualPathSafely('/%252e%252e/secret.txt')).toBeNull()
    expect(decodeVirtualPathSafely('/a/..\\secret.txt')).toBeNull()
    expect(decodeVirtualPathSafely('/a/file%00.html')).toBeNull()
    expect(decodeVirtualPathSafely('/%ZZbad')).toBeNull()
  })

  it('keeps relative and root-relative paths strictly inside root', () => {
    expect(resolveWithinRoot('/sites/app', './about.html', '/index.html')).toEqual({
      relativePath: '/about.html',
      absolutePath: '/sites/app/about.html'
    })
    expect(resolveWithinRoot('/sites/app', '/assets/logo.png', '/pages/sub.html')).toEqual({
      relativePath: '/assets/logo.png',
      absolutePath: '/sites/app/assets/logo.png'
    })
    expect(resolveWithinRoot('/sites/app', '../../other/secret.txt', '/index.html')).toBeNull()
    expect(resolveWithinRoot('/sites/app', '/%2e%2e/other/secret.txt', '/index.html')).toBeNull()
    expect(isPathWithinRoot('/sites/app', '/sites/app/index.html')).toBe(true)
    expect(isPathWithinRoot('/sites/app', '/sites/app2/index.html')).toBe(false)
    expect(isPathWithinRoot('/sites/app', '/sites/other/index.html')).toBe(false)
  })

  it('encodes literal tildes safely and sanitizes download filenames', () => {
    expect(encodeVirtualSegment('my~dir', true)).toBe('my%7Edir')
    expect(encodeVirtualSegment('日本語 テスト%', true)).toBe('%E6%97%A5%E6%9C%AC%E8%AA%9E%20%E3%83%86%E3%82%B9%E3%83%88%25')
    expect(sanitizeDownloadFilename('../../etc/passwd')).toBe('passwd')
    expect(sanitizeDownloadFilename('   ')).toBe('download')
    expect(sanitizeDownloadFilename('a:b*c?d.txt')).toBe('a_b_c_d.txt')
  })

  it('blocks URLs matching the TxunOS host origin across root and subpath deployments', () => {
    expect(isSameAsHostOrigin('https://txun.test/', 'https://txun.test')).toBe(true)
    expect(isSameAsHostOrigin('https://txun.test/txun/', 'https://txun.test')).toBe(true)
    expect(isSameAsHostOrigin('https://example.com/', 'https://txun.test')).toBe(false)
  })
})

describe('Double-nested opaque sandbox document and CSP hardening', () => {
  it('enforces matching outer and inner CSP, disables WebRTC, omits allow-same-origin, and emits valid bootstrap JS', () => {
    const perms = basePermissions({ allowedOrigins: ['https://api.example.com'] })
    const csp = buildSandboxCsp(perms)
    expect(csp).toContain('default-src \'none\'')
    expect(csp).toContain('frame-src \'none\'')
    expect(csp).toContain('worker-src \'none\'')
    expect(csp).toContain('object-src \'none\'')
    expect(csp).toContain('connect-src blob: data: https://api.example.com')

    const srcdoc = buildDoubleNestedSandboxSrcdoc(
      {
        status: 200,
        resolvedPath: '/index.html',
        title: 'Demo',
        headHtml: '',
        htmlAttributes: { lang: 'en' },
        bodyAttributes: {},
        bodyHtml: '<main>Hello</main>',
        stylesheets: [],
        scripts: [],
        modules: {},
        assets: [],
        diagnostics: []
      },
      {
        sessionId: 'sess-1',
        generation: 1,
        siteId: perms.siteId,
        virtualUrl: 'txun://local/txunos-default/sites/demo/~/index.html',
        pathname: '/index.html',
        search: '',
        hash: '',
        permissions: perms
      }
    )

    // Outer wrapper embeds inner sandbox="allow-scripts" without allow-same-origin or popups
    expect(srcdoc).toContain('sandbox="allow-scripts"')
    expect(srcdoc).not.toContain('allow-same-origin')
    expect(srcdoc).not.toContain('allow-popups')
    expect(srcdoc).not.toContain('allow-top-navigation')

    // Extract inner srcdoc and verify bootstrap script parses cleanly with Acorn (no regex/escape syntax bugs)
    const doc = new DOMParser().parseFromString(srcdoc, 'text/html')
    const innerIframe = doc.querySelector('iframe')
    expect(innerIframe).not.toBeNull()
    expect(innerIframe?.getAttribute('sandbox')).toBe('allow-scripts')

    const innerHtml = innerIframe?.getAttribute('srcdoc') ?? ''
    const innerDoc = new DOMParser().parseFromString(innerHtml, 'text/html')
    const bootstrapCode = innerDoc.querySelector('script')?.textContent ?? ''
    expect(bootstrapCode).toContain('RTCPeerConnection')
    expect(bootstrapCode).toContain('window.txun')
    expect(() => parseAcorn(bootstrapCode, { ecmaVersion: 'latest', sourceType: 'script' })).not.toThrow()
  })

  it('produces pure script-src none document with zero scripts when user JavaScript is disabled', () => {
    const perms = basePermissions({ javascript: false })
    expect(buildSandboxCsp(perms, false)).toContain('script-src \'none\'')

    const srcdoc = buildDoubleNestedSandboxSrcdoc(
      {
        status: 200,
        resolvedPath: '/index.html',
        title: 'Static Only',
        headHtml: '',
        htmlAttributes: { lang: 'en' },
        bodyAttributes: {},
        bodyHtml: '<p>Safe static content</p>',
        stylesheets: [{ css: 'p { color: red; }' }],
        scripts: [],
        modules: {},
        assets: [],
        diagnostics: []
      },
      {
        sessionId: 'sess-2',
        generation: 1,
        siteId: perms.siteId,
        virtualUrl: 'txun://local/txunos-default/sites/demo/~/index.html',
        pathname: '/index.html',
        search: '',
        hash: '',
        permissions: perms
      }
    )

    const doc = new DOMParser().parseFromString(srcdoc, 'text/html')
    expect(doc.querySelectorAll('script')).toHaveLength(0)
    const innerHtml = doc.querySelector('iframe')?.getAttribute('srcdoc') ?? ''
    const innerDoc = new DOMParser().parseFromString(innerHtml, 'text/html')
    expect(innerDoc.querySelectorAll('script')).toHaveLength(0)
    expect(innerDoc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content')).toContain('script-src \'none\'')
  })
})

describe('SandboxBridgeController two-phase RPC authorization', () => {
  it('rejects stale requests when permission generation changes mid-flight before returning results', async () => {
    const deferred = Promise.withResolvers<Blob>()
    const siteId = makeLocalSiteId('txunos-default', '/sites/demo')
    const server = new VirtualSiteServer({
      stat: async ref => ({ ...ref, name: 'data.json', kind: 'file' }),
      readFileBlob: () => deferred.promise
    })
    const session = server.createSession({
      siteId,
      rootRef: { mountId: 'txunos-default', path: '/sites/demo' },
      entryPage: '/index.html',
      mode: 'static',
      permissionGeneration: 1
    })

    let currentGen = 1
    let currentPerms = basePermissions({ siteId, localFetch: true })
    const bridge = new SandboxBridgeController(
      server,
      session.sessionId,
      1,
      siteId,
      null,
      {
        readFileBlob: async () => new Blob(['']),
        writeFile: async () => {}
      },
      {
        getPermissions: () => currentPerms,
        getCurrentGeneration: () => currentGen
      }
    )

    // Wire a mock iframe + MessageChannel pair
    let transferredPort: MessagePort | null = null
    const mockIframe = {
      contentWindow: {
        postMessage: (_msg: unknown, _origin: string, transfer?: Transferable[]) => {
          transferredPort = (transfer?.[0] as MessagePort) ?? null
        }
      }
    } as unknown as HTMLIFrameElement

    bridge.attach(mockIframe, {
      status: 200,
      resolvedPath: '/index.html',
      title: 'Demo',
      headHtml: '',
      htmlAttributes: { lang: 'en' },
      bodyAttributes: {},
      bodyHtml: '',
      stylesheets: [],
      scripts: [],
      modules: {},
      assets: [],
      diagnostics: []
    })
    expect(transferredPort).not.toBeNull()

    const replies: Array<Record<string, unknown>> = []
    transferredPort!.onmessage = (ev: MessageEvent) => {
      if (ev.data && typeof ev.data === 'object' && ev.data.__txunRpcReply) {
        replies.push(ev.data as Record<string, unknown>)
      }
    }

    // 1. Mismatched sessionId rejected immediately
    transferredPort!.postMessage({
      __txunRpc: true,
      id: 1,
      sessionId: 'wrong-session',
      generation: 1,
      method: 'fetch',
      params: { path: '/data.json', method: 'GET' }
    })

    // 2. Valid fetch started while gen === 1, then permissions change to gen === 2 before blob resolves
    transferredPort!.postMessage({
      __txunRpc: true,
      id: 2,
      sessionId: session.sessionId,
      generation: 1,
      method: 'fetch',
      params: { path: '/data.json', method: 'GET' }
    })

    await new Promise(resolve => setTimeout(resolve, 20))
    currentGen = 2
    currentPerms = basePermissions({ siteId, localFetch: false })
    server.updateSessionGeneration(siteId, 2)
    deferred.resolve(new Blob(['{"secret":true}'], { type: 'application/json' }))

    await vi.waitFor(() => expect(replies.length).toBeGreaterThanOrEqual(2))
    const reply1 = replies.find(r => r.id === 1)
    const reply2 = replies.find(r => r.id === 2)
    expect(reply1?.ok).toBe(false)
    expect(reply1?.errorName).toBe('SecurityError')
    expect(reply2?.ok).toBe(false)
    expect(reply2?.errorName).toBe('SecurityError')
    expect(reply2?.result).toBeUndefined()

    bridge.dispose()
  })
})

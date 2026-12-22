import { describe, expect, it } from 'vitest'
import {
  rewriteCssAsync,
  rewriteEsModule,
  transformHtmlDocument,
  TXUN_LOCAL_MODULE_PREFIX
} from '../../layers/browser/app/runtime/module-rewriter'
import { buildDoubleNestedSandboxSrcdoc } from '../../layers/browser/app/runtime/sandbox-document'
import type { SitePermissions } from '../../layers/browser/app/types/site'

const basePerms: SitePermissions = {
  siteId: 'local:txunos-default:/project',
  kind: 'local',
  javascript: true,
  localFetch: true,
  allowedOrigins: [],
  camera: 'block',
  microphone: 'block',
  updatedAt: 0
}

describe('Acorn ES Module rewriter', () => {
  it('rewrites static imports, re-exports, dynamic import(), and import.meta.url without touching strings or comments', () => {
    const source = `
      // import fake from './ignored.js'
      const text = "import fake2 from './also-ignored.js'; import.meta.url";
      import def, { foo } from './utils/foo.js';
      export { bar } from '/shared/bar.js';
      export * from './reexport.js';
      const url = new URL('./icon.svg', import.meta.url).href;
      const lazy = () => import('./chunks/lazy.js');
    `
    const result = rewriteEsModule(source, '/src/main.js', '/project')
    expect(result.dependencies).toEqual(expect.arrayContaining([
      '/src/utils/foo.js',
      '/shared/bar.js',
      '/src/reexport.js'
    ]))
    expect(result.dependencies).not.toContain('/src/ignored.js')
    expect(result.dependencies).not.toContain('/src/also-ignored.js')

    expect(result.code).toContain(`"${TXUN_LOCAL_MODULE_PREFIX}/src/utils/foo.js"`)
    expect(result.code).toContain(`"${TXUN_LOCAL_MODULE_PREFIX}/shared/bar.js"`)
    expect(result.code).toContain(`"${TXUN_LOCAL_MODULE_PREFIX}/src/reexport.js"`)
    expect(result.code).toContain('"https://txun.local/src/main.js"')
    expect(result.code).toContain('window.__txunImport((\'./chunks/lazy.js\'), "/src/main.js")')
    // String literal remains intact
    expect(result.code).toContain('import fake2 from \'./also-ignored.js\'')
  })

  it('refuses root-escaping import specifiers', () => {
    const source = 'import secret from "../../secret.js"; console.log(secret);'
    const result = rewriteEsModule(source, '/index.js', '/project')
    expect(result.dependencies).toEqual([])
    expect(result.code).not.toContain('@txun-local/secret.js')
  })
})

describe('PostCSS stylesheet rewriter', () => {
  it('inlines nested @import with media queries, prevents cycles, and rewrites local url() assets', async () => {
    const sheets: Record<string, string> = {
      '/styles/base.css': '@import "./cycle.css" screen and (min-width: 600px); .hero { background: url("../img/bg.png"); }',
      '/styles/cycle.css': '@import "./base.css"; .card { color: #0ea5e9; }'
    }
    const result = await rewriteCssAsync(
      '@import "./base.css"; .icon { background-image: url("data:image/svg+xml;base64,AAA"), url("../../escape.png"); }',
      '/styles/main.css',
      '/project',
      {
        resolveImport: async path => sheets[path] ?? null,
        rewriteAssetUrl: async path => `__TXUN_CSS_ASSET__${encodeURIComponent(path)}__`
      }
    )

    expect(result.css).toContain('@media screen and (min-width: 600px)')
    expect(result.css).toContain('.card { color: #0ea5e9; }')
    expect(result.css).toContain('__TXUN_CSS_ASSET__')
    expect(result.css).toContain('data:image/svg+xml;base64,AAA')
    expect(result.assetPaths).toEqual(['/img/bg.png'])
  })
})

describe('parse5 HTML document transformer (zero-DOM, zero-network parsing)', () => {
  it('works in pure Node without DOMParser and extracts stylesheets, scripts, and local assets', () => {
    expect(typeof (globalThis as { DOMParser?: unknown }).DOMParser).toBe('undefined')
    const html = `<!doctype html>
      <html lang="ja">
        <head>
          <title>Test Page</title>
          <link rel="stylesheet" href="./app.css">
          <style>body { margin: 0; }</style>
        </head>
        <body class="dark">
          <img src="./photo.png" alt="pic">
          <script type="module" src="./main.js"></script>
          <script>window.x = 1;</script>
        </body>
      </html>`

    const transformed = transformHtmlDocument(html, '/index.html', '/project', { allowScripts: true })
    expect(transformed.title).toBe('Test Page')
    expect(transformed.htmlAttributes.lang).toBe('ja')
    expect(transformed.stylesheets).toHaveLength(2)
    expect(transformed.scripts).toHaveLength(2)
    expect(transformed.localAssets).toContain('/photo.png')
    expect(transformed.bodyHtml).toContain('data-txun-src="/photo.png"')
    expect(transformed.bodyHtml).not.toContain('<script')
  })

  it('strips resource hints, nested frame/object/embed sources, and unpermitted external URLs across HTML, srcset, SVG, and inline styles', () => {
    const hostile = `<!doctype html>
      <html>
        <head>
          <base href="https://evil.example/">
          <meta http-equiv="refresh" content="0;url=https://evil.example/redirect">
          <meta http-equiv="Content-Security-Policy" content="default-src *">
          <link rel="preload" as="image" href="https://evil.example/preload.png">
          <link rel="modulepreload" href="https://evil.example/mod.js">
          <link rel="prefetch" href="https://evil.example/prefetch.json">
          <link rel="dns-prefetch" href="https://evil.example">
          <link rel="preconnect" href="https://evil.example">
          <link rel="icon" href="https://evil.example/favicon.ico">
          <link rel="manifest" href="https://evil.example/manifest.json">
          <link rel="stylesheet" href="https://evil.example/unpermitted.css">
          <link rel="stylesheet" href="https://allowed.example/ok.css">
        </head>
        <body background="https://evil.example/bg.png">
          <img src="https://evil.example/img.png" srcset="https://evil.example/a.png 1x, ./local.png 2x">
          <picture><source srcset="https://evil.example/pic.webp 1x, https://allowed.example/pic.webp 2x"></picture>
          <video src="https://evil.example/vid.mp4" poster="https://evil.example/poster.jpg">
            <track src="https://evil.example/sub.vtt">
          </video>
          <audio src="https://evil.example/sound.mp3"></audio>
          <iframe src="https://evil.example/frame.html" srcdoc="<img src='https://evil.example/nested.png'>"></iframe>
          <object data="https://evil.example/obj.svg"></object>
          <embed src="https://evil.example/embed.svg">
          <svg><image href="https://evil.example/svg.png" xlink:href="https://evil.example/svg2.png"></image><use href="https://evil.example/sprite.svg#a"></use><image href="./local-icon.svg"></image></svg>
          <div style="background-image: url('https://evil.example/inline.png'); color: red;">Text</div>
          <script src="https://evil.example/leak.js"></script>
        </body>
      </html>`

    const transformed = transformHtmlDocument(hostile, '/index.html', '/project', {
      allowScripts: true,
      allowedOrigins: ['https://allowed.example']
    })

    // No unpermitted external URL remains anywhere in serialized head/body/stylesheets/scripts
    const combined = `${transformed.headHtml}\n${transformed.bodyHtml}`
    expect(combined).not.toContain('evil.example')
    expect(combined).not.toContain('<base')
    expect(combined).not.toContain('http-equiv="refresh"')
    expect(combined).not.toContain('Content-Security-Policy')
    expect(combined).not.toContain('rel="preload"')
    expect(combined).not.toContain('rel="preconnect"')
    expect(combined).not.toContain('rel="dns-prefetch"')
    expect(combined).not.toContain('rel="prefetch"')
    expect(combined).not.toContain('rel="icon"')
    expect(combined).not.toContain('rel="manifest"')
    expect(combined).not.toContain('srcdoc=')
    expect(combined).toContain('color: red')

    // Local assets extracted from srcset and SVG href
    expect(transformed.localAssets).toEqual(expect.arrayContaining(['/local.png', '/local-icon.svg']))
    expect(transformed.bodyHtml).toContain('data-txun-srcset=')
    expect(transformed.bodyHtml).toContain('data-txun-href="/local-icon.svg"')

    // Permitted origin stylesheet and srcset preserved
    expect(transformed.stylesheets).toEqual([
      { inline: false, externalHref: 'https://allowed.example/ok.css', media: undefined }
    ])
    expect(transformed.bodyHtml).toContain('https://allowed.example/pic.webp 2x')

    // Unpermitted external script stripped and blocked URLs recorded for diagnostics
    expect(transformed.scripts).toEqual([])
    const blockedUrls = transformed.blockedExternalUrls.map(entry => entry.url)
    expect(blockedUrls.length).toBeGreaterThanOrEqual(10)
    expect(blockedUrls).toContain('https://evil.example/img.png')
    expect(blockedUrls).toContain('https://evil.example/leak.js')
    expect(blockedUrls).toContain('https://evil.example/inline.png')
  })

  it('strips all scripts and inline event handlers when allowScripts is false', () => {
    const html = '<!doctype html><html><body><button onclick="alert(1)" onmouseover="x()">Click</button><a href="javascript:alert(2)">Bad</a><script>alert(3)</script></body></html>'
    const transformed = transformHtmlDocument(html, '/index.html', '/project', { allowScripts: false })
    expect(transformed.scripts).toEqual([])
    expect(transformed.bodyHtml).not.toContain('onclick')
    expect(transformed.bodyHtml).not.toContain('onmouseover')
    expect(transformed.bodyHtml).not.toContain('javascript:')
    expect(transformed.bodyHtml).not.toContain('<script')
  })

  it('places trusted sandbox bootstrap BEFORE user headHtml and bodyHtml and separates documentBasePath from initial pathname', () => {
    const srcdoc = buildDoubleNestedSandboxSrcdoc(
      {
        status: 200,
        resolvedPath: '/app/shell.html',
        isFallbackHtml: true,
        title: 'SPA',
        headHtml: '<meta name="user-head-marker" content="1">',
        htmlAttributes: { lang: 'en' },
        bodyAttributes: {},
        bodyHtml: '<img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" onload="window.__ran=1">',
        stylesheets: [],
        scripts: [],
        modules: {},
        assets: [],
        diagnostics: []
      },
      {
        sessionId: 'sess-boot',
        generation: 1,
        siteId: basePerms.siteId,
        virtualUrl: 'txun://local/txunos-default/project/~/dashboard/settings',
        pathname: '/dashboard/settings',
        documentBasePath: '/app/shell.html',
        search: '',
        hash: '',
        permissions: basePerms
      }
    )

    // Extract escaped inner srcdoc attribute from outer iframe
    const match = srcdoc.match(/srcdoc="([^"]+)"/)
    expect(match).not.toBeNull()
    const innerHtml = match![1]!
      .replaceAll('&quot;', '"')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&')

    const bootstrapIdx = innerHtml.indexOf('const DOC_BASE_PATH = CFG.documentBasePath')
    const userHeadIdx = innerHtml.indexOf('user-head-marker')
    const bodyIdx = innerHtml.indexOf('<body')
    expect(bootstrapIdx).toBeGreaterThan(0)
    expect(userHeadIdx).toBeGreaterThan(bootstrapIdx)
    expect(bodyIdx).toBeGreaterThan(userHeadIdx)
    expect(innerHtml).toContain('"pathname":"/dashboard/settings"')
    expect(innerHtml).toContain('"documentBasePath":"/app/shell.html"')
  })
})

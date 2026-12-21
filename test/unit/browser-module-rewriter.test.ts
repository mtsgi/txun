// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import {
  rewriteCssAsync,
  rewriteEsModule,
  transformHtmlDocument,
  TXUN_LOCAL_MODULE_PREFIX
} from '../../layers/browser/app/runtime/module-rewriter'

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

describe('DOMParser HTML document transformer', () => {
  it('extracts stylesheets, module/classic scripts, and local assets when scripts are allowed', () => {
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

  it('strips all scripts and inline event handlers when allowScripts is false', () => {
    const html = '<!doctype html><html><body><button onclick="alert(1)" onmouseover="x()">Click</button><a href="javascript:alert(2)">Bad</a><script>alert(3)</script></body></html>'
    const transformed = transformHtmlDocument(html, '/index.html', '/project', { allowScripts: false })
    expect(transformed.scripts).toEqual([])
    expect(transformed.bodyHtml).not.toContain('onclick')
    expect(transformed.bodyHtml).not.toContain('onmouseover')
    expect(transformed.bodyHtml).not.toContain('javascript:')
    expect(transformed.bodyHtml).not.toContain('<script')
  })
})

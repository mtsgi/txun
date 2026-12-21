// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import {
  classifyAddressInput,
  formatVirtualLocalUrl,
  parseVirtualLocalUrl
} from '../../layers/browser/app/utils/address'
import {
  extractHtmlMetadata,
  isWithinWebAppScope,
  parseWebAppManifest,
  validateThemeColor
} from '../../layers/browser/app/utils/manifest'

describe('Virtual local address codec and omnibox classifier', () => {
  it('round-trips special characters, Unicode, percent signs, and literal tildes unambiguously', () => {
    const rootRef = { mountId: 'drive~1', path: '/日本語 フォルダ/v1~beta%20demo' }
    const pagePath = '/pages/note~1 (final).html'
    const url = formatVirtualLocalUrl(rootRef, pagePath, '?q=a%20b', '#sec~2')
    expect(url).toContain('/~/')
    expect(url).toContain('%7E')

    const parsed = parseVirtualLocalUrl(url)
    expect(parsed).toEqual({
      rootRef,
      pagePath,
      query: '?q=a%20b',
      hash: '#sec~2'
    })
  })

  it('classifies URLs, search keywords, local virtual URLs, relative local paths, txun intents, and dangerous schemes', () => {
    expect(classifyAddressInput('txun://home', { searchEngine: 'duckduckgo' })).toEqual({ kind: 'home' })
    expect(classifyAddressInput('txun://docs/guide/getting-started', { searchEngine: 'duckduckgo' })).toEqual({
      kind: 'intent',
      url: 'txun://docs/guide/getting-started'
    })
    expect(classifyAddressInput('example.com/path', { searchEngine: 'duckduckgo' })).toEqual({
      kind: 'web',
      url: 'https://example.com/path'
    })
    expect(classifyAddressInput('txunos virtual http', { searchEngine: 'duckduckgo' })).toMatchObject({
      kind: 'search',
      query: 'txunos virtual http'
    })
    expect(classifyAddressInput('https://host.test/txun/', { searchEngine: 'duckduckgo', hostOrigin: 'https://host.test' })).toEqual({
      kind: 'blocked-host-origin',
      url: 'https://host.test/txun/'
    })
    expect(classifyAddressInput('javascript:alert(1)', { searchEngine: 'duckduckgo' })).toMatchObject({ kind: 'invalid' })
    expect(classifyAddressInput('file:///etc/passwd', { searchEngine: 'duckduckgo' })).toMatchObject({ kind: 'invalid' })

    const rel = classifyAddressInput('./about.html?x=1#top', {
      searchEngine: 'duckduckgo',
      currentLocalRoot: { mountId: 'txunos-default', path: '/sites/demo' },
      currentLocalPage: '/index.html'
    })
    expect(rel).toMatchObject({
      kind: 'local',
      pagePath: '/about.html',
      query: '?x=1',
      hash: '#top'
    })

    const escaped = classifyAddressInput('../../secret.html', {
      searchEngine: 'duckduckgo',
      currentLocalRoot: { mountId: 'txunos-default', path: '/sites/demo' },
      currentLocalPage: '/index.html'
    })
    expect(escaped).toMatchObject({ kind: 'invalid', reason: 'outside-root' })
  })
})

describe('Web App Manifest parser and scope enforcement', () => {
  it('extracts valid metadata, validates theme color, and never auto-grants permissions', () => {
    const manifestJson = JSON.stringify({
      name: 'Quick Memo',
      short_name: 'Memo',
      description: 'Offline notes',
      start_url: '/app/index.html',
      scope: '/app/',
      theme_color: '#0ea5e9',
      permissions: ['camera', 'microphone', 'all_urls'],
      icons: [{ src: './icon.png', sizes: '192x192', type: 'image/png' }]
    })

    const meta = parseWebAppManifest(manifestJson, {
      kind: 'local',
      manifestPathOrUrl: '/manifest.webmanifest',
      fallbackStartUrl: '/index.html',
      rootPath: '/sites/memo'
    })
    expect(meta.name).toBe('Memo')
    expect(meta.startUrl).toBe('/app/index.html')
    expect(meta.scope).toBe('/app/')
    expect(meta.themeColor).toBe('#0ea5e9')
    expect(meta.iconHref).toBe('./icon.png')
    expect('permissions' in meta).toBe(false)

    // Reject CSS injection in theme_color
    expect(validateThemeColor('#0ea5e9; background: url(evil)')).toBeUndefined()
    expect(validateThemeColor('#fff')).toBe('#fff')
  })

  it('extracts HTML fallback metadata and strictly checks local and external scopes', () => {
    const htmlMeta = extractHtmlMetadata(
      '<html><head><title>My Site</title><meta name="description" content="Desc"><meta name="theme-color" content="#10b981"><link rel="manifest" href="./site.webmanifest"></head></html>'
    )
    expect(htmlMeta.name).toBe('My Site')
    expect(htmlMeta.description).toBe('Desc')
    expect(htmlMeta.themeColor).toBe('#10b981')
    expect(htmlMeta.manifestHref).toBe('./site.webmanifest')

    // Local scope boundary (no prefix spoofing)
    expect(isWithinWebAppScope('local', '/app/', '/app/index.html')).toBe(true)
    expect(isWithinWebAppScope('local', '/app/', '/app/sub/page.html')).toBe(true)
    expect(isWithinWebAppScope('local', '/app/', '/app2/index.html')).toBe(false)
    expect(isWithinWebAppScope('local', '/app/', '/other.html')).toBe(false)

    // External scope boundary (no origin or prefix spoofing)
    expect(isWithinWebAppScope('external', 'https://example.com/app/', 'https://example.com/app/home')).toBe(true)
    expect(isWithinWebAppScope('external', 'https://example.com/app/', 'https://example.com/app2/home')).toBe(false)
    expect(isWithinWebAppScope('external', 'https://example.com/app/', 'https://example.com.evil.test/app/home')).toBe(false)
  })
})

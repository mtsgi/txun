import type { SitePermissions } from '../types/site'
import { normalizeHttpOrigin } from '../utils/address'
import type { BuiltPagePayload } from './virtual-server'

export interface SandboxDocumentConfig {
  sessionId: string
  generation: number
  siteId: string
  virtualUrl: string
  pathname: string
  /** 実際に配信された HTML（SPA フォールバック時はエントリー HTML）のサイト内パス。相対リソース解決基準。 */
  documentBasePath?: string
  search: string
  hash: string
  permissions: SitePermissions
}

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function renderAttrs(attrs: Record<string, string>): string {
  return Object.entries(attrs)
    .filter(([name]) => /^[a-z][a-z0-9:_-]*$/i.test(name) && !name.toLowerCase().startsWith('on'))
    .map(([name, val]) => ` ${name}="${escapeHtmlAttr(val)}"`)
    .join('')
}

/**
 * サイト権限から外枠・内枠で共有する厳格な CSP を生成する。
 * `allowScripts: false` の場合は `script-src 'none'` とし、信頼済みブートストラップ含め一切の JS 実行を禁止する。
 */
export function buildSandboxCsp(permissions: SitePermissions, allowScripts = permissions.javascript): string {
  const safeOrigins = permissions.allowedOrigins
    .map(origin => normalizeHttpOrigin(origin))
    .filter((origin): origin is string => Boolean(origin))
  const originList = safeOrigins.length ? ` ${safeOrigins.join(' ')}` : ''

  return [
    'default-src \'none\'',
    allowScripts ? `script-src 'unsafe-inline' blob:${originList}` : 'script-src \'none\'',
    `style-src 'unsafe-inline' blob:${originList}`,
    `img-src blob: data:${originList}`,
    `font-src blob: data:${originList}`,
    `media-src blob: data:${originList}`,
    `connect-src blob: data:${originList}`,
    'frame-src \'none\'',
    'child-src \'none\'',
    'worker-src \'none\'',
    'object-src \'none\'',
    'form-action \'none\'',
    'base-uri \'none\''
  ].join('; ')
}

/**
 * ユーザー JS 有効時に内枠へ埋め込む信頼済みブートストラップコード。
 * WebRTC 遮断、MessageChannel ハンドシェイク、Import Map + Blob URL 解決、
 * fetch/XHR/DOM/History/Navigation シム、`window.txun` ブリッジ、DevTools テレメトリを担う。
 */
function buildInnerBootstrapScript(config: SandboxDocumentConfig, resolvedDocumentPath: string): string {
  const allowedOrigins = config.permissions.allowedOrigins
    .map(origin => normalizeHttpOrigin(origin))
    .filter((origin): origin is string => Boolean(origin))

  const bootMeta = JSON.stringify({
    sessionId: config.sessionId,
    generation: config.generation,
    siteId: config.siteId,
    virtualUrl: config.virtualUrl,
    pathname: config.pathname,
    documentBasePath: config.documentBasePath || resolvedDocumentPath || config.pathname || '/index.html',
    search: config.search,
    hash: config.hash,
    allowedOrigins,
    localFetch: config.permissions.localFetch
  })

  return `(function(){
  'use strict';
  const CFG = ${bootMeta};
  const TXUN_ORIGIN = 'https://txun.local';
  const MOD_PREFIX = '@txun-local';
  const DOC_BASE_PATH = CFG.documentBasePath || CFG.pathname || '/index.html';

  // 1. ユーザーコード実行前に WebRTC の主要入口を凍結遮断する
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'mozRTCPeerConnection', 'RTCDataChannel']) {
    try { Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false }); } catch {}
  }

  let port = null;
  let nextRpcId = 1;
  const pendingRpc = new Map();
  const queuedEvents = [];
  const blobUrls = new Set();
  const assetBlobMap = new Map();
  const initialModuleMap = new Map();
  const dynamicModuleCache = new Map();

  function trackBlob(blob) {
    const url = URL.createObjectURL(blob);
    blobUrls.add(url);
    return url;
  }

  window.addEventListener('pagehide', () => {
    for (const url of blobUrls) {
      try { URL.revokeObjectURL(url); } catch {}
    }
    blobUrls.clear();
  });

  function sendEvent(event) {
    const msg = Object.assign({ sessionId: CFG.sessionId, generation: CFG.generation }, event);
    if (port) {
      try { port.postMessage({ __txunEvent: true, event: msg }); } catch {}
    } else if (queuedEvents.length < 200) {
      queuedEvents.push(msg);
    }
  }

  function rpc(method, params, transfer) {
    if (!port) return Promise.reject(new DOMException('Sandbox bridge is not ready', 'AbortError'));
    return new Promise((resolve, reject) => {
      const id = nextRpcId++;
      pendingRpc.set(id, { resolve, reject });
      try {
        port.postMessage({
          __txunRpc: true,
          id,
          sessionId: CFG.sessionId,
          generation: CFG.generation,
          method,
          params: params || {}
        }, transfer || []);
      } catch (err) {
        pendingRpc.delete(id);
        reject(err);
      }
    });
  }

  // 2. Console / 例外キャプチャ（4 KiB 上限）
  function formatArg(val) {
    if (typeof val === 'string') return val;
    if (val instanceof Error) return val.stack || (val.name + ': ' + val.message);
    try { return JSON.stringify(val); } catch { return String(val); }
  }
  function clip(text) {
    return text.length > 4096 ? text.slice(0, 4096) + '…' : text;
  }
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
    const orig = console[level] ? console[level].bind(console) : () => {};
    console[level] = function(...args) {
      try {
        sendEvent({ kind: 'console', level, text: clip(args.map(formatArg).join(' ')), timestamp: Date.now() });
      } catch {}
      return orig(...args);
    };
  }
  window.addEventListener('error', (e) => {
    const text = e.error ? formatArg(e.error) : (e.message || 'Script error');
    sendEvent({ kind: 'console', level: 'error', text: clip(text), timestamp: Date.now() });
  });
  window.addEventListener('unhandledrejection', (e) => {
    sendEvent({ kind: 'console', level: 'error', text: clip('Unhandled rejection: ' + formatArg(e.reason)), timestamp: Date.now() });
  });

  // 3. 仮想ロケーションと History API シム
  const locState = {
    virtualUrl: CFG.virtualUrl,
    pathname: CFG.pathname || '/',
    search: CFG.search || '',
    hash: CFG.hash || ''
  };
  if (locState.hash && locState.hash.startsWith('#')) {
    try { window.location.hash = locState.hash; } catch {}
  }

  function updateVirtualLocation(urlLike, mode) {
    if (typeof urlLike !== 'string') return;
    try {
      const resolved = new URL(urlLike, TXUN_ORIGIN + locState.pathname);
      if (resolved.origin !== TXUN_ORIGIN) return;
      locState.pathname = resolved.pathname;
      locState.search = resolved.search;
      locState.hash = resolved.hash;
      sendEvent({ kind: 'history', mode, path: resolved.pathname, query: resolved.search, hash: resolved.hash });
    } catch {}
  }

  const origPushState = history.pushState.bind(history);
  const origReplaceState = history.replaceState.bind(history);
  history.pushState = function(state, unused, url) {
    if (url !== undefined && url !== null) updateVirtualLocation(String(url), 'push');
    try { return origPushState(state, unused); } catch {}
  };
  history.replaceState = function(state, unused, url) {
    if (url !== undefined && url !== null) updateVirtualLocation(String(url), 'replace');
    try { return origReplaceState(state, unused); } catch {}
  };
  window.addEventListener('hashchange', () => {
    locState.hash = window.location.hash || '';
    sendEvent({ kind: 'history', mode: 'replace', path: locState.pathname, query: locState.search, hash: locState.hash });
  });

  // 4. ローカル / 外部 URL 判別
  function resolveLocalPath(rawUrl) {
    if (typeof rawUrl !== 'string') return null;
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith(TXUN_ORIGIN)) {
      try {
        const u = new URL(trimmed);
        return u.pathname + u.search;
      } catch { return null; }
    }
    if (/^(?:https?:|blob:|data:|mailto:|tel:|javascript:)/i.test(trimmed)) return null;
    return trimmed;
  }

  function isOriginAllowed(rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
      return CFG.allowedOrigins.includes(u.origin);
    } catch { return false; }
  }

  // 5. fetch シム（ローカルは MessageChannel、許可済み外部オリジンはネイティブ fetch で CORS/CSP 維持）
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async function(input, init) {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : (input && input.url) || '';
    const method = (init && init.method) || (input && typeof input === 'object' && 'method' in input ? input.method : 'GET') || 'GET';
    const started = performance.now();
    const localPath = resolveLocalPath(rawUrl);
    if (localPath !== null) {
      if (!CFG.localFetch) {
        sendEvent({ kind: 'network', url: localPath, method, status: 'blocked', durationMs: 0, resourceType: 'fetch', error: 'Local fetch blocked', timestamp: Date.now() });
        throw new TypeError('Local resource fetch is disabled by site permissions.');
      }
      const res = await rpc('fetch', { path: localPath, basePath: DOC_BASE_PATH, method });
      const bodyBytes = res.body instanceof ArrayBuffer ? new Uint8Array(res.body) : new Uint8Array(0);
      return new Response(bodyBytes, { status: res.status, statusText: res.statusText, headers: res.headers });
    }
    if (/^https?:\\/\\//i.test(rawUrl)) {
      if (!isOriginAllowed(rawUrl)) {
        sendEvent({ kind: 'network', url: rawUrl, method, status: 'blocked', durationMs: Math.round(performance.now() - started), resourceType: 'fetch', error: 'Origin not in site allowlist', timestamp: Date.now() });
        throw new TypeError('External origin is not allowed by site permissions: ' + rawUrl);
      }
      try {
        const resp = await nativeFetch(input, init);
        sendEvent({ kind: 'network', url: rawUrl, method, status: resp.status, durationMs: Math.round(performance.now() - started), resourceType: 'fetch', timestamp: Date.now() });
        return resp;
      } catch (err) {
        sendEvent({ kind: 'network', url: rawUrl, method, status: 'error', durationMs: Math.round(performance.now() - started), resourceType: 'fetch', error: err instanceof Error ? err.message : String(err), timestamp: Date.now() });
        throw err;
      }
    }
    return nativeFetch(input, init);
  };

  // 6. XMLHttpRequest シム（ローカル相対・サイトルート相対・https://txun.local に対応）
  const NativeXHR = window.XMLHttpRequest;
  class VirtualXHR extends NativeXHR {
    open(method, url, asyncFlag, user, password) {
      this.__txunMethod = method || 'GET';
      this.__txunUrl = String(url || '');
      const localPath = resolveLocalPath(this.__txunUrl);
      this.__txunLocal = localPath;
      if (localPath === null) {
        return super.open(method, url, asyncFlag !== false, user, password);
      }
    }
    send(body) {
      if (this.__txunLocal === null || this.__txunLocal === undefined) {
        if (/^https?:\\/\\//i.test(this.__txunUrl || '') && !isOriginAllowed(this.__txunUrl)) {
          sendEvent({ kind: 'network', url: this.__txunUrl, method: this.__txunMethod || 'GET', status: 'blocked', durationMs: 0, resourceType: 'xhr', error: 'Origin not in site allowlist', timestamp: Date.now() });
          setTimeout(() => {
            this.dispatchEvent(new ProgressEvent('error'));
            this.dispatchEvent(new ProgressEvent('loadend'));
          }, 0);
          return;
        }
        return super.send(body);
      }
      const localPath = this.__txunLocal;
      const method = this.__txunMethod || 'GET';
      rpc('fetch', { path: localPath, basePath: DOC_BASE_PATH, method }).then((res) => {
        const bytes = res.body instanceof ArrayBuffer ? new Uint8Array(res.body) : new Uint8Array(0);
        const text = new TextDecoder().decode(bytes);
        const responseVal = this.responseType === 'arraybuffer'
          ? bytes.buffer
          : this.responseType === 'blob'
            ? new Blob([bytes], { type: (res.headers && res.headers['Content-Type']) || 'application/octet-stream' })
            : this.responseType === 'json'
              ? (() => { try { return JSON.parse(text); } catch { return null; } })()
              : text;
        Object.defineProperties(this, {
          readyState: { value: 4, configurable: true },
          status: { value: res.status, configurable: true },
          statusText: { value: res.statusText || '', configurable: true },
          response: { value: responseVal, configurable: true },
          responseText: { value: text, configurable: true },
          responseURL: { value: TXUN_ORIGIN + (res.resolvedPath || localPath), configurable: true }
        });
        this.dispatchEvent(new Event('readystatechange'));
        this.dispatchEvent(new ProgressEvent('load'));
        this.dispatchEvent(new ProgressEvent('loadend'));
      }).catch(() => {
        Object.defineProperties(this, {
          readyState: { value: 4, configurable: true },
          status: { value: 0, configurable: true }
        });
        this.dispatchEvent(new Event('readystatechange'));
        this.dispatchEvent(new ProgressEvent('error'));
        this.dispatchEvent(new ProgressEvent('loadend'));
      });
    }
  }
  window.XMLHttpRequest = VirtualXHR;

  // 7. 動的 import() ローダー（初期 importmap 外の遅延分割チャンクも依存グラフごと Blob URL 解決）
  window.__txunImport = async function(specifier, basePath) {
    const spec = String(specifier || '');
    const localPath = resolveLocalPath(spec);
    if (localPath === null) {
      if (/^https?:\\/\\//i.test(spec) && !isOriginAllowed(spec)) {
        throw new TypeError('External module origin is not allowed: ' + spec);
      }
      return import(spec);
    }
    const existingKey = MOD_PREFIX + (localPath.startsWith('/') ? localPath : '/' + localPath.replace(/^\\.\\//, ''));
    if (initialModuleMap.has(existingKey)) {
      return import(initialModuleMap.get(existingKey));
    }
    const res = await rpc('module', {
      specifier: localPath,
      basePath: basePath || DOC_BASE_PATH,
      loadedKeys: Array.from(initialModuleMap.keys())
    });
    const entryKey = res.entryKey;
    if (dynamicModuleCache.has(entryKey)) return dynamicModuleCache.get(entryKey);

    const pending = res.modules || {};
    const keys = Object.keys(pending);
    const localBlobUrls = new Map();
    // 循環のない依存から順に解決し、@txun-local/... 参照を子側 Blob URL へ差し替える
    const resolvedOrder = [];
    const visiting = new Set();
    const visited = new Set();
    function visit(k) {
      if (visited.has(k) || visiting.has(k) || !(k in pending)) return;
      visiting.add(k);
      const code = pending[k];
      for (const other of keys) {
        if (other !== k && code.includes(JSON.stringify(other))) visit(other);
      }
      visiting.delete(k);
      visited.add(k);
      resolvedOrder.push(k);
    }
    for (const k of keys) visit(k);
    for (const k of resolvedOrder) {
      let code = pending[k];
      for (const [depKey, depUrl] of localBlobUrls.entries()) {
        code = code.replaceAll(JSON.stringify(depKey), JSON.stringify(depUrl));
      }
      const blobUrl = trackBlob(new Blob([code], { type: 'text/javascript; charset=utf-8' }));
      localBlobUrls.set(k, blobUrl);
    }
    const targetUrl = localBlobUrls.get(entryKey) || initialModuleMap.get(entryKey);
    if (!targetUrl) throw new TypeError('Failed to resolve dynamic module: ' + spec);
    const modPromise = import(targetUrl);
    dynamicModuleCache.set(entryKey, modPromise);
    return modPromise;
  };

  // 8. 動的ローカル資産のオンデマンド解決（img / audio / video / source / svg）
  async function loadAssetBlobUrl(rawPath) {
    const localPath = resolveLocalPath(rawPath);
    if (localPath === null) return null;
    if (assetBlobMap.has(localPath)) return assetBlobMap.get(localPath);
    const res = await rpc('asset', { path: localPath, basePath: DOC_BASE_PATH });
    if (res.status !== 200 || !(res.body instanceof ArrayBuffer)) return null;
    const url = trackBlob(new Blob([res.body], { type: res.mime || 'application/octet-stream' }));
    assetBlobMap.set(localPath, url);
    if (res.resolvedPath) assetBlobMap.set(res.resolvedPath, url);
    return url;
  }

  function hydrateSrcset(el, rawSrcset) {
    const parts = rawSrcset.split(',').map(s => s.trim()).filter(Boolean);
    Promise.all(parts.map(async (part) => {
      const idx = part.search(/\\s/);
      const pathPart = idx === -1 ? part : part.slice(0, idx);
      const desc = idx === -1 ? '' : part.slice(idx).trim();
      const url = assetBlobMap.get(pathPart) || await loadAssetBlobUrl(pathPart);
      return url ? (desc ? url + ' ' + desc : url) : '';
    })).then((resolved) => {
      const joined = resolved.filter(Boolean).join(', ');
      if (joined) el.setAttribute('srcset', joined);
    }).catch(() => {});
  }

  function hydrateElement(el) {
    if (!el || el.nodeType !== 1) return;
    const dataSrc = el.getAttribute('data-txun-src');
    if (dataSrc) {
      el.removeAttribute('data-txun-src');
      const cached = assetBlobMap.get(dataSrc);
      if (cached) el.setAttribute('src', cached);
      else void loadAssetBlobUrl(dataSrc).then((url) => { if (url) el.setAttribute('src', url); });
    }
    const dataPoster = el.getAttribute('data-txun-poster');
    if (dataPoster) {
      el.removeAttribute('data-txun-poster');
      const cached = assetBlobMap.get(dataPoster);
      if (cached) el.setAttribute('poster', cached);
      else void loadAssetBlobUrl(dataPoster).then((url) => { if (url) el.setAttribute('poster', url); });
    }
    const dataSrcset = el.getAttribute('data-txun-srcset');
    if (dataSrcset) {
      el.removeAttribute('data-txun-srcset');
      hydrateSrcset(el, dataSrcset);
    }
    const dataHref = el.getAttribute('data-txun-href');
    if (dataHref) {
      el.removeAttribute('data-txun-href');
      const cached = assetBlobMap.get(dataHref);
      if (cached) el.setAttribute('href', cached);
      else void loadAssetBlobUrl(dataHref).then((url) => { if (url) el.setAttribute('href', url); });
    }
    const dataXlinkHref = el.getAttribute('data-txun-xlink-href');
    if (dataXlinkHref) {
      el.removeAttribute('data-txun-xlink-href');
      const cached = assetBlobMap.get(dataXlinkHref);
      if (cached) el.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', cached);
      else void loadAssetBlobUrl(dataXlinkHref).then((url) => { if (url) el.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', url); });
    }
    if (['IMG', 'AUDIO', 'VIDEO', 'SOURCE', 'TRACK'].includes(el.tagName)) {
      const raw = el.getAttribute('src');
      if (raw && resolveLocalPath(raw) !== null) {
        el.removeAttribute('src');
        void loadAssetBlobUrl(raw).then((url) => { if (url) el.setAttribute('src', url); });
      }
    }
  }

  const domObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'attributes' && m.target) {
        hydrateElement(m.target);
      } else if (m.type === 'childList') {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          hydrateElement(node);
          if (node.querySelectorAll) {
            for (const child of node.querySelectorAll('img,audio,video,source,track,[data-txun-src],[data-txun-poster],[data-txun-srcset],[data-txun-href],[data-txun-xlink-href]')) {
              hydrateElement(child);
            }
          }
        }
      }
    }
  });

  // 9. リンク遷移の捕捉（同一サイト・ハッシュ・外部リンクを安全に分離）
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!target) return;
    const href = (target.getAttribute('href') || '').trim();
    if (!href) return;
    if (href.startsWith('#')) {
      return;
    }
    e.preventDefault();
    if (/^https?:\\/\\//i.test(href)) {
      sendEvent({ kind: 'navigate-external', url: href });
      return;
    }
    if (/^(?:javascript|vbscript|data|blob):/i.test(href)) return;
    try {
      const resolved = new URL(href, TXUN_ORIGIN + locState.pathname);
      if (resolved.origin === TXUN_ORIGIN) {
        sendEvent({ kind: 'navigate-local', path: resolved.pathname, query: resolved.search, hash: resolved.hash });
      }
    } catch {}
  });

  // 編集中・メディア再生中の自動休止保護ヒント
  document.addEventListener('input', () => sendEvent({ kind: 'activity', active: true }), { once: true, capture: true });
  document.addEventListener('play', () => sendEvent({ kind: 'activity', active: true }), { capture: true });

  // 10. window.txun 専用ブリッジ公開
  const txunApi = Object.freeze({
    version: '1',
    location: Object.freeze({
      get virtualUrl() { return locState.virtualUrl; },
      get pathname() { return locState.pathname; },
      get search() { return locState.search; },
      get hash() { return locState.hash; },
      get siteId() { return CFG.siteId; },
      get href() { return locState.pathname + locState.search + locState.hash; }
    }),
    storage: Object.freeze({
      getItem: (key) => rpc('storage.getItem', { key: String(key) }),
      setItem: (key, value) => rpc('storage.setItem', { key: String(key), value: String(value) }),
      removeItem: (key) => rpc('storage.removeItem', { key: String(key) }),
      clear: () => rpc('storage.clear', {}),
      keys: () => rpc('storage.keys', {}),
      usage: () => rpc('storage.usage', {})
    }),
    files: Object.freeze({
      pickFiles: async (options) => {
        const list = await rpc('files.pick', options || {});
        return (Array.isArray(list) ? list : []).map((item) => {
          const bytes = item.buffer instanceof ArrayBuffer ? new Uint8Array(item.buffer) : new Uint8Array(0);
          return Object.freeze({
            name: item.name,
            type: item.type,
            size: item.size,
            lastModified: item.lastModified,
            bytes,
            text: () => new TextDecoder().decode(bytes),
            arrayBuffer: () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
          });
        });
      },
      saveFile: async (options) => {
        const opts = options || {};
        let buffer;
        if (typeof opts.content === 'string') {
          buffer = new TextEncoder().encode(opts.content).buffer;
        } else if (opts.content instanceof Uint8Array) {
          buffer = opts.content.buffer.slice(opts.content.byteOffset, opts.content.byteOffset + opts.content.byteLength);
        } else if (opts.content instanceof ArrayBuffer) {
          buffer = opts.content.slice(0);
        } else {
          buffer = new Uint8Array(0).buffer;
        }
        return rpc('files.save', {
          suggestedName: opts.suggestedName,
          mimeType: opts.mimeType,
          extensions: opts.extensions,
          title: opts.title,
          buffer
        }, [buffer]);
      }
    })
  });
  Object.defineProperty(window, 'txun', { value: txunApi, writable: false, configurable: false });

  // 11. 親からのハンドシェイクと初期ブートデータ受信
  async function bootPage(boot) {
    // 初期資産を子側 Blob URL へ展開
    for (const asset of (boot.assets || [])) {
      const url = trackBlob(new Blob([asset.buffer], { type: asset.mime || 'application/octet-stream' }));
      assetBlobMap.set(asset.path, url);
    }

    // CSS 適用（__TXUN_CSS_ASSET__...__ を子側 Blob URL へ置換）
    for (const sheet of (boot.stylesheets || [])) {
      if (sheet.externalHref) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = sheet.externalHref;
        if (sheet.media) link.media = sheet.media;
        document.head.appendChild(link);
      } else if (typeof sheet.css === 'string') {
        const replaced = sheet.css.replace(/__TXUN_CSS_ASSET__([^_]+?)__/g, (_, enc) => {
          try {
            const p = decodeURIComponent(enc);
            return assetBlobMap.get(p) || '';
          } catch { return ''; }
        });
        const style = document.createElement('style');
        if (sheet.media) style.media = sheet.media;
        style.textContent = replaced;
        document.head.appendChild(style);
      }
    }

    // DOM 内の初期ローカル資産を解決し、動的追加も監視開始
    for (const el of document.querySelectorAll('[data-txun-src],[data-txun-poster],[data-txun-srcset],[data-txun-href],[data-txun-xlink-href]')) {
      hydrateElement(el);
    }
    domObserver.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'poster', 'srcset', 'href', 'xlink:href'] });

    // ES Modules 用 Import Map 生成
    const modules = boot.modules || {};
    const imports = {};
    for (const [key, code] of Object.entries(modules)) {
      const url = trackBlob(new Blob([code], { type: 'text/javascript; charset=utf-8' }));
      imports[key] = url;
      initialModuleMap.set(key, url);
    }
    if (Object.keys(imports).length > 0) {
      const im = document.createElement('script');
      im.type = 'importmap';
      im.textContent = JSON.stringify({ imports });
      document.head.appendChild(im);
    }

    // スクリプトを HTML の出現順に実行
    for (const script of (boot.scripts || [])) {
      await new Promise((resolve) => {
        const el = document.createElement('script');
        if (script.kind === 'module') el.type = 'module';
        if (script.externalSrc) {
          el.src = script.externalSrc;
          el.onload = () => resolve();
          el.onerror = () => resolve();
          document.body.appendChild(el);
        } else if (script.moduleKey && initialModuleMap.has(script.moduleKey)) {
          el.src = initialModuleMap.get(script.moduleKey);
          el.onload = () => resolve();
          el.onerror = () => resolve();
          document.body.appendChild(el);
        } else if (typeof script.code === 'string') {
          el.textContent = script.code;
          document.body.appendChild(el);
          resolve();
        } else {
          resolve();
        }
      });
    }

    // タイトル変更監視
    let lastTitle = document.title || '';
    const titleObs = new MutationObserver(() => {
      if (document.title !== lastTitle) {
        lastTitle = document.title;
        sendEvent({ kind: 'title', title: lastTitle });
      }
    });
    titleObs.observe(document.head, { childList: true, subtree: true, characterData: true });
    sendEvent({ kind: 'ready', title: document.title || '' });
  }

  window.addEventListener('message', (e) => {
    if (!e.data || e.data.type !== 'txun-sandbox-init' || e.data.sessionId !== CFG.sessionId || e.data.generation !== CFG.generation || !e.ports || !e.ports[0]) {
      return;
    }
    if (port) return;
    port = e.ports[0];
    port.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg) return;
      if (msg.__txunBoot) {
        void bootPage(msg.boot);
        return;
      }
      if (msg.__txunRpcReply) {
        const entry = pendingRpc.get(msg.id);
        if (!entry) return;
        pendingRpc.delete(msg.id);
        if (msg.ok) entry.resolve(msg.result);
        else {
          const err = new Error(msg.error || 'RPC failed');
          if (msg.errorName) err.name = msg.errorName;
          entry.reject(err);
        }
      }
    };
    while (queuedEvents.length > 0) {
      const next = queuedEvents.shift();
      try { port.postMessage({ __txunEvent: true, event: next }); } catch {}
    }
  });
})();`
}

/**
 * 二重ネスト Opaque-Origin サンドボックス用の外枠 `srcdoc` HTML を構築する。
 * 外枠と内枠の両方に同一 CSP（`frame-src 'none'` 含む）を適用することで、
 * 内枠からの任意 URL 遷移（TxunOS オリジン・外部サイト）および未許可通信をエンジン水準で遮断する。
 */
export function buildDoubleNestedSandboxSrcdoc(
  payload: BuiltPagePayload,
  config: SandboxDocumentConfig
): string {
  const allowScripts = config.permissions.javascript
  const csp = buildSandboxCsp(config.permissions, allowScripts)

  let staticStylesHtml = ''
  let bodyHtml = payload.bodyHtml
  if (!allowScripts) {
    // JS 無効時: スタイルとローカル資産を data: URL として静的に埋め込み、script-src 'none' で描画する
    staticStylesHtml = payload.stylesheets.map((sheet) => {
      if (sheet.externalHref) {
        return `<link rel="stylesheet" href="${escapeHtmlAttr(sheet.externalHref)}"${sheet.media ? ` media="${escapeHtmlAttr(sheet.media)}"` : ''}>`
      }
      const css = (sheet.css ?? '').replace(/__TXUN_CSS_ASSET__([^_]+?)__/g, (_, enc) => {
        try {
          const p = decodeURIComponent(enc)
          return payload.staticDataUrls[p] ?? ''
        } catch {
          return ''
        }
      })
      return `<style${sheet.media ? ` media="${escapeHtmlAttr(sheet.media)}"` : ''}>${css.replaceAll('</style', '<\\/style')}</style>`
    }).join('\n')

    bodyHtml = bodyHtml
      .replace(/data-txun-src="([^"]+)"/g, (_, path) => {
        const dataUrl = payload.staticDataUrls[path]
        return dataUrl ? `src="${escapeHtmlAttr(dataUrl)}"` : ''
      })
      .replace(/data-txun-poster="([^"]+)"/g, (_, path) => {
        const dataUrl = payload.staticDataUrls[path]
        return dataUrl ? `poster="${escapeHtmlAttr(dataUrl)}"` : ''
      })
      .replace(/data-txun-href="([^"]+)"/g, (_, path) => {
        const dataUrl = payload.staticDataUrls[path]
        return dataUrl ? `href="${escapeHtmlAttr(dataUrl)}"` : ''
      })
      .replace(/data-txun-xlink-href="([^"]+)"/g, (_, path) => {
        const dataUrl = payload.staticDataUrls[path]
        return dataUrl ? `xlink:href="${escapeHtmlAttr(dataUrl)}"` : ''
      })
      .replace(/data-txun-srcset="([^"]+)"/g, (_, rawSrcset: string) => {
        const mapped = rawSrcset
          .split(',')
          .map(part => part.trim())
          .filter(Boolean)
          .map((part) => {
            const idx = part.search(/\s/)
            const p = idx === -1 ? part : part.slice(0, idx)
            const desc = idx === -1 ? '' : part.slice(idx).trim()
            const dataUrl = payload.staticDataUrls[p]
            return dataUrl ? (desc ? `${dataUrl} ${desc}` : dataUrl) : ''
          })
          .filter(Boolean)
          .join(', ')
        return mapped ? `srcset="${escapeHtmlAttr(mapped)}"` : ''
      })
  }

  const bootstrapTag = allowScripts
    ? `<script>${buildInnerBootstrapScript(config, payload.resolvedPath).replaceAll('</script', '<\\/script')}</script>`
    : ''

  // 信頼済みブートストラップは必ずユーザー由来 headHtml / bodyHtml より先に評価し、隔離機構の初期化前にユーザーコードを実行させない
  const innerHtml = [
    '<!doctype html>',
    `<html${renderAttrs(payload.htmlAttributes)}>`,
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttr(csp)}">`,
    '<meta name="referrer" content="no-referrer">',
    `<title>${escapeHtmlAttr(payload.title || 'Local Site')}</title>`,
    bootstrapTag,
    payload.headHtml,
    staticStylesHtml,
    '</head>',
    `<body${renderAttrs(payload.bodyAttributes)}>`,
    bodyHtml,
    '</body>',
    '</html>'
  ].join('\n')

  const escapedInner = escapeHtmlAttr(innerHtml)
  const sandboxAttr = allowScripts ? 'allow-scripts' : ''

  // 外枠リレースクリプトは JS 有効時のみ埋め込み、親から転送された MessagePort を内枠へ一度だけ渡す
  const outerRelay = allowScripts
    ? `<script>
(function(){
  const inner = document.getElementById('txun-inner');
  let relayed = false;
  let queued = null;
  function tryRelay() {
    if (relayed || !queued || !inner || !inner.contentWindow) return;
    relayed = true;
    const msg = queued;
    queued = null;
    inner.contentWindow.postMessage(msg.data, '*', msg.ports);
  }
  inner.addEventListener('load', tryRelay, { once: true });
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || relayed) return;
    if (!e.data || e.data.type !== 'txun-sandbox-init' || e.data.sessionId !== ${JSON.stringify(config.sessionId)} || e.data.generation !== ${JSON.stringify(config.generation)}) return;
    queued = { data: e.data, ports: Array.from(e.ports || []) };
    if (inner.contentWindow) tryRelay();
  });
})();
</script>`
    : ''

  return [
    '<!doctype html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttr(csp)}">`,
    '<meta name="referrer" content="no-referrer">',
    '<style>html,body,iframe{width:100%;height:100%;margin:0;padding:0;border:0;display:block;overflow:hidden;background:transparent}</style>',
    '</head>',
    '<body>',
    `<iframe id="txun-inner" sandbox="${sandboxAttr}" allow="camera 'none'; microphone 'none'; geolocation 'none'" referrerpolicy="no-referrer" srcdoc="${escapedInner}"></iframe>`,
    outerRelay,
    '</body>',
    '</html>'
  ].join('\n')
}

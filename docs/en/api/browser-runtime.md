---
id: api/browser-runtime
title: Browser Runtime API
description: Type contracts, async session lifecycle, permission behavior, and security model for the window.txun bridge (location, storage, files) inside local site sandboxes.
section: api
order: 8
apiGroup: browser-runtime
keywords:
  - window.txun
  - TxunRuntimeApi
  - TxunLocationInfo
  - TxunStorageBridge
  - TxunFilesBridge
  - MessageChannel
  - sandbox
---

<a id="overview"></a>
## `window.txun` Surface & Availability

When a local website runs inside TxunOS Browser (or a standalone local Web App) with JavaScript execution enabled in site permissions, the double-nested sandbox exposes a frozen `window.txun` object implementing `TxunRuntimeApi`.

- Never exposed to external websites (`http://` / `https://`).
- Not injected when JavaScript is blocked for the site (the frame runs purely static under `script-src 'none'`).
- Not available in single-HTML fallback mode ([`IsolatedHtmlPreview`](./components.md#isolated-html-preview)). Always feature-detect with `if (window.txun)` before calling bridge APIs.

<a id="location-and-lifecycle"></a>
## `window.txun.location` & Session Lifecycle

`window.txun.location` (`TxunLocationInfo`) provides the virtual local URL and normalized site identity inside an opaque origin (`window.location.origin === "null"`).

- `virtualUrl`: Full `txun://local/...` virtual address.
- `pathname` / `search` / `hash` / `href`: Site-root-relative path, query, and hash, kept in sync with SPA `history.pushState` / `replaceState`.
- `siteId`: Normalized `local:<mountId>:<rootPath>` identifier.

Every async bridge call (`storage`, `files`, local `fetch`) travels over a private `MessageChannel` port to the trusted parent controller, which validates requests in **two phases**—both upon receipt and immediately before committing side effects or returning results:

1. `sessionId` matches an active virtual delivery session.
2. `generation` matches the site's current permission generation.
3. Neither the site's storage scope nor `browser` is currently undergoing a storage reset (`resetting`).

Closing a tab, unmounting, suspending, changing the root directory, updating site permissions, or clearing site data immediately invalidates older sessions and generations. Each asynchronous page load owns its own session and bridge instance, so a stale load completing or failing late disposes only its own resources without clobbering newer loads or resurrecting iframes, and stale RPC calls reject with `SecurityError` or `AbortError`.

<a id="storage-bridge"></a>
## `window.txun.storage` (Per-Site Persistence)

`TxunStorageBridge` exposes an asynchronous key-value store backed by Core's [`useAppStorage`](./devices-storage.md#desktop-storage) under a per-site namespace (`browser-site:<siteHash>`).

- Standard `window.localStorage` and `window.indexedDB` are blocked or non-persistent inside opaque origins; use `window.txun.storage` for site persistence. Full compatibility with standard Storage APIs is not guaranteed.
- **Quotas & key limits**:
  - Maximum per-key value size: **2 MiB** (UTF-8 byte length)
  - Maximum total size per site: **16 MiB** (sum of UTF-8 value byte lengths across all keys)
  - Maximum keys per site: **1,000 keys**
- **Update accounting & atomic locking**: Updating an existing key subtracts its previous byte length before evaluating the 16 MiB limit. Quota verification and persistence run atomically under exclusive Web Locks (`storageLock`) plus an in-process queue, preventing concurrent writes across Browser tabs, standalone Web Apps, and multiple host browser tabs from exceeding the quota.
- **Over-quota behavior**: Writes exceeding any limit reject with `QuotaExceededError` (`DOMException`) without corrupting existing data. If stored data already exceeds 16 MiB, TxunOS never auto-deletes existing keys; only new keys or growing updates are rejected while non-growing updates, `removeItem()`, and `clear()` remain permitted.
- Shared seamlessly between regular Browser tabs and standalone Web Apps for the same `siteId`.

```ts title="Using window.txun.storage" sample="browser-runtime-storage"
/** ローカルサイトの永続データブリッジ（window.txun.storage）の安全な利用例。 */
export async function loadAndSaveSiteState(note: string): Promise<{ siteId: string, notes: string[], bytes: number }> {
  const runtime = window.txun
  if (!runtime) throw new Error('window.txun is only available inside TxunOS local site sandboxes.')

  const raw = await runtime.storage.getItem('notes')
  const parsed: string[] = raw ? JSON.parse(raw) as string[] : []
  const next = [...parsed, note]
  await runtime.storage.setItem('notes', JSON.stringify(next))
  const bytes = await runtime.storage.usage()
  return { siteId: runtime.location.siteId, notes: next, bytes }
}
```

<a id="files-bridge"></a>
## `window.txun.files` (Explicit File Pick & Save)

`TxunFilesBridge` mediates file reading and writing strictly through user-confirmed Core file dialogs ([`useFileDialog`](./dialogs.md#file-dialog)).

- Sandboxed scripts cannot list drives or access arbitrary paths directly.
- `pickFiles()` returns immutable snapshots (`TxunPickedFile`) capped at **16 MiB** per file, or `[]` if cancelled.
- `saveFile()` writes up to **16 MiB** of text or binary data to the user-chosen destination and resolves to `TxunSaveFileResult` (`{ saved, name, bytes }`).

```ts title="Using window.txun.files" sample="browser-runtime-files"
/** Core 共通ファイルダイアログ経由での明示的な読み込み・保存（window.txun.files）。 */
export async function importAndExportMarkdown(): Promise<string | null> {
  const runtime = window.txun
  if (!runtime) return null

  const picked = await runtime.files.pickFiles({
    title: 'Import Markdown',
    extensions: ['md', 'txt'],
    multiple: false
  })
  const first = picked[0]
  if (!first) return null

  const content = first.text()
  const saved = await runtime.files.saveFile({
    title: 'Export Copy',
    suggestedName: `copy-${first.name}`,
    content,
    mimeType: 'text/markdown',
    extensions: ['md']
  })
  return saved.saved ? (saved.name ?? first.name) : null
}
```

<a id="security-and-differences"></a>
## Sandbox Boundary, Permission Errors & Web API Differences

- **Zero-network HTML parsing & double-nested opaque sandbox**: Parent HTML transformation runs with pure-JS `parse5`, guaranteeing zero speculative network fetches before the sandbox is built. Both outer and inner `<iframe sandbox="allow-scripts" srcdoc>` elements share matching strict CSP directives (`default-src 'none'`, `frame-src 'none'`, `worker-src 'none'`, `object-src 'none'`, `form-action 'none'`, `base-uri 'none'`) with `allow-same-origin` omitted, and trusted bootstrap executes before any user `<head>` or `<body>` markup.
- **Exact-origin external allowlist**: By default only `connect-src blob:` is permitted and all external network requests are blocked. Only exact origins explicitly added by the user (e.g. `https://api.example.com`) are permitted by `parse5` filtering and CSP. Requests execute directly from the sandbox rather than through a parent proxy—never bypassing CORS and never attaching TxunOS cookies or credentials. Disallowed HTTP 302 redirect targets are blocked by Chromium CSP.
- **WebRTC & media devices**: Trusted bootstrap disables `RTCPeerConnection` globals in the initial window. Because `navigator.mediaDevices.getUserMedia` throws `SecurityError` inside opaque origins by browser specification, camera and microphone are transparently displayed as unavailable.
- **Error semantics**:
  - Local `fetch` / `XMLHttpRequest` with `localFetch` disabled rejects with `TypeError`.
  - Disallowed external `fetch` rejects with `TypeError` and CSP enforcement.
  - Storage writes exceeding the 2 MiB per-key, 16 MiB per-site total, or 1,000-key limits reject with `QuotaExceededError` (`DOMException`).
  - Stale `window.txun.*` calls after session end, permission change, or site data reset reject with `SecurityError` or `AbortError`.

See [Local Web Development](../guide/local-web-development.md#overview) and [Web App Registration and Execution](../guide/web-apps.md#overview) for full workflow guidance.

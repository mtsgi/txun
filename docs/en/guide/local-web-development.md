---
id: guide/local-web-development
title: Local Web Development
description: Run local websites from OPFS and external mounts using the double-nested opaque-origin virtual HTTP engine, txun://local/ URLs, Live Reload, and DevTools.
section: guide
order: 12
keywords:
  - Browser
  - local web development
  - txun://local/
  - OPFS
  - ES Modules
  - SPA
  - Live Reload
  - DevTools
  - sandbox
---

<a id="overview"></a>
## Overview & Isolation Model

TxunOS Browser runs regular external website tabs and local website development tabs side by side in the same window. Local websites execute inside a **double-nested opaque-origin sandbox** (`<iframe sandbox="allow-scripts" srcdoc>`) backed by a **`MessageChannel` virtual HTTP engine**.

- **Why direct Service Worker serving is not used**: Empirical Chromium verification showed that `<iframe sandbox="allow-scripts">` (without `allow-same-origin`) has an opaque origin and completely bypasses Service Worker interception, while header-based `CSP: sandbox` leaves subresources unintercepted and fails open if sandbox attributes are omitted. The double-nested opaque sandbox guarantees that local content never receives TxunOS host-origin privileges while working online and offline.
- **Service Worker defense in depth**: `public/sw.js` explicitly rejects direct requests under the virtual prefix (`/__txun_site/` and `/txun/__txun_site/`) with `403 Forbidden` (`Cache-Control: no-store`) and never mixes them into the OS shell cache.
- **External website isolation**: External iframes omit `allow-same-origin`, `allow-popups`, `allow-top-navigation`, and `allow-downloads` (`sandbox="allow-scripts allow-forms"`) so HTTP redirects, links, forms, or scripts cannot escalate into the TxunOS host origin. Browser never redirects to the host browser, opens escaping popups, or proxies around embedding restrictions.

<a id="drives-and-projects"></a>
## OPFS, External Mounts & Project Registration

A local site uses either the parent directory of an opened HTML file or an explicitly selected project folder as its virtual document root.

- **OPFS & external mounts**: Powered by Core [`useFileSystem`](../api/filesystem.md#fileref-model) and `FileRef` (`{ mountId, path }`), enforcing path normalization, root boundaries, and traversal rejection. When an external mount loses host permission, an explicit re-authorization prompt is shown.
- **Optional project registration**: Save a project's name, root folder, entry page, delivery mode (Static / SPA), and Live Reload preference from the Site Info popover into Browser's app storage. TxunOS never writes hidden config files into your source directory.
- **Ad-hoc preview & Intent launch**: Open HTML files or project folders without registering them from Browser Home, menus, Text Editor, Files, or Terminal via Intents. Existing defaults (Text Editor for HTML open, Files for directory open) remain intact; Browser registers as an explicit candidate.

<a id="virtual-url"></a>
## `txun://local/` Address Specification

Local virtual addresses use the following canonical format:

```text
txun://local/<encodedMountId>/<encodedRootSegments...>/~/<encodedPagePath>[?query][#hash]
```

- `/~/` unambiguously separates the root directory from the site-relative page path.
- Folder or file names containing spaces, Unicode, `%`, or literal `~` remain lossless and unambiguous because literal `~` is percent-encoded as `%7E`.
- Multi-pass percent-encoded traversal, backslashes, and `..` escapes beyond the site root are rejected.
- Directory paths resolve to `index.html` when present and otherwise return a virtual `404`.

<a id="assets-and-esm"></a>
## HTML, CSS, JavaScript & ES Modules

The virtual HTTP engine uses mature parsers to rewrite and serve local resources on demand:

- **HTML**: Parsed in the trusted parent with `parse5`, a pure-JavaScript WHATWG HTML5 parser that never instantiates browser DOM or triggers speculative network requests. Before constructing the sandbox, the transformer strips `<base>`, `<meta http-equiv="content-security-policy|refresh">`, resource hints (`preload`, `modulepreload`, `prefetch`, `dns-prefetch`, `preconnect`, `icon`, `manifest`), nested iframe/plugin fetch attributes, and external URLs outside the site allowlist. Trusted bootstrap runs before any user `<head>` or `<body>` markup. When JavaScript is disabled for a site, `<script>` tags and `on*` event attributes are stripped and the frame runs purely statically under `script-src 'none'`.
- **CSS**: Parsed with `postcss` and `postcss-value-parser` to inline local `@import` rules (with cycle and depth guards) and resolve `url(...)` assets.
- **JavaScript / ES Modules**: Parsed with `acorn` AST to rewrite static `import`, `export ... from`, circular dependencies, re-exports, `import.meta.url`, and dynamic `import()` chunks using an initial Import Map plus an on-demand Blob URL loader.
- **Local `fetch` / `XMLHttpRequest`**: Relative and root-relative URLs route over `MessageChannel` RPC into the virtual HTTP engine, returning accurate MIME types and 404 statuses.

<a id="static-and-spa"></a>
## Static Mode, SPA Mode & Vite-Built Apps

Delivery mode can be toggled per site, and each virtual session tracks the **site entry HTML (`entryPage`)** independently from the **currently displayed virtual route (`pagePath`)**:

- **Static mode**: Serves exact matching files (and directory `index.html`) and returns `404` for every missing path.
- **SPA mode**: Falls back to the site's actual entry HTML (a registered project's `entryPage`, or the preserved start HTML / default `/index.html` for unregistered sites) strictly for page navigation requests. Because `entryPage` is preserved across tab duplication, cross-window moves, session restore, and standalone Web App launch, directly opening, reloading, or navigating Back/Forward on virtual routes works reliably.
- **Entry-HTML-anchored relative assets & 404 safety**: After an SPA fallback, relative asset resolution for HTML, CSS, JS, and runtime `fetch`/`XHR` is anchored to the resolved entry HTML rather than the virtual route segment. Missing explicit assets (`.js`, `.css`, `.json`, images, fonts, etc.) and non-navigation requests always return `404`.
- **Pre-built frontend bundles**: Supports Vite-built Vue and React applications (static and dynamic split chunks, `import.meta.url` assets, hash routing, and History API routing). Node.js servers, SSR, and build servers are out of scope.

> [!NOTE]
> `history.pushState` and `history.replaceState` synchronize the virtual pathname with the TxunOS Browser address bar and tab history without modifying the host browser URL. Because full standard `window.location` compatibility is not possible inside an opaque sandbox, read the virtual path through [`window.txun.location`](../api/browser-runtime.md#location-and-lifecycle) or your router.

<a id="livereload-and-devtools"></a>
## Live Reload & DevTools

- **Live Reload**: Subscribes to Core file system change events (`useFileSystem().subscribe`) and reloads after a 250 ms debounce when saved files change within the project root. Updates occurring while a tab or window is hidden are deferred and applied when visible again. Toggleable per site and cleaned up on tab close or root change (HMR is out of scope). Edits made outside TxunOS on external mounts are not auto-observed and require manual reload.
- **DevTools**: Collapsible, resizable panel (full-pane on narrow windows) for local tabs:
  - **Console**: Logs, warnings, errors, uncaught exceptions, level filters, and search (capped at 500 entries).
  - **Network**: Observable local and external requests with status, duration, 404s, and permission blocks (capped at 500 entries).
  - **Application**: Four-state permission summary and [`window.txun.storage`](../api/browser-runtime.md#storage-bridge) viewer/editor/reset.
  - **Device**: Responsive viewport preview with presets and custom width/height.
- DevTools never inspects external website DOM, Console, or Network, and does not include full DOM/CSS inspectors or JS breakpoints.

<a id="offline-and-limits"></a>
## Offline Execution, Downloads & Limitations

- **Offline support**: Once the OS app shell and `/_nuxt/` bundles are cached by the Service Worker, OPFS local sites and local Web Apps run fully offline.
- **Conflict-safe streaming downloads**: Browser downloads stream directly into Core FS (default `txunos-default:/Downloads`) via `ReadableStream` without buffering all chunks in memory. When a filename already exists, Browser preserves the existing file and saves under a numbered name (`name (1).ext`) by default, handling concurrent download races, cancellations, and write failures without corrupting existing files. Explicit overwrite flows confirm through Core's shared dialog.
- **Single-HTML fallback**: When virtual delivery is unavailable (or fallback mode is preferred in settings), Browser falls back to the verified single-HTML preview ([`IsolatedHtmlPreview`](../api/components.md#isolated-html-preview)). If sandbox isolation cannot be guaranteed at all, execution is refused.
- **Browser & sandbox constraints**:

| Capability | Local Site (Double Opaque Sandbox) | External Website (Opaque Iframe) |
| --- | --- | --- |
| URL, title & history | Fully synchronized with virtual location | Initial URL only; internal navigations, title, and load success are unobservable |
| Persistent storage | [`window.txun.storage`](../api/browser-runtime.md#storage-bridge) (per-site, 16 MiB total, shared with Web Apps) | Cookies/IndexedDB blocked by opaque sandbox; host browser storage cannot be managed |
| External network | Blocked by default; exact-origin allowlist enforced in both `parse5` transform and CSP (including 302 redirects) | Governed by host browser iframe policy |
| Camera / Microphone | Unavailable (`SecurityError` in opaque origin; explicitly shown) | Depends on host browser permission and non-opaque origin policies |
| File pick & downloads | [`window.txun.files`](../api/browser-runtime.md#files-bridge) and Browser downloads (conflict-safe streaming into Core FS) | Internal cross-origin iframe pickers/downloads cannot be intercepted |
| Auto-suspend protection | Input/playback detection + configurable auto-suspend | Always protected from auto-suspend because internal state cannot be observed |

See [Web App Registration and Execution](./web-apps.md#overview) for standalone windows and shared storage, [Browser Runtime API](../api/browser-runtime.md#overview) for exact `window.txun` types, and [Building a Local Web App](../cookbook/local-web-app.md#prepare-project) for a step-by-step tutorial.

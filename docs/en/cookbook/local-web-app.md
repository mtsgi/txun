---
id: cookbook/local-web-app
title: Building a Local Web App
description: End-to-end tutorial walking from Text Editor and Files to Browser, Live Reload, DevTools, window.txun.storage, Manifest, standalone Web App launch, offline use, and Settings management.
section: cookbook
order: 7
keywords:
  - cookbook
  - local web app
  - Text Editor
  - Files
  - Browser
  - window.txun.storage
  - Web App Manifest
  - offline
---

<a id="prepare-project"></a>
## 1. Create a Project Folder on OPFS

In this walkthrough you will build an offline-capable memo app under `/sites/quick-memo/` on the built-in OPFS drive and take it from Text Editor and Files through Browser into a standalone TxunOS Web App.

1. Open **Files**, create a `sites` folder on the built-in drive, and create `quick-memo` inside it.
2. You will place four files inside the project root:

```text
/sites/quick-memo/
  index.html
  styles.css
  app.js
  manifest.webmanifest
```

<a id="edit-files"></a>
## 2. Author HTML, CSS, and JavaScript in Text Editor

Open **Text Editor** and save the following files in `/sites/quick-memo/`:

```html title="/sites/quick-memo/index.html"
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Quick Memo</title>
    <link rel="manifest" href="./manifest.webmanifest" />
    <link rel="stylesheet" href="./styles.css" />
  </head>
  <body>
    <main class="memo-app">
      <h1>Quick Memo</h1>
      <form id="memo-form">
        <input id="memo-input" type="text" placeholder="Write a memo..." required />
        <button type="submit">Add</button>
        <button id="export-btn" type="button">Export JSON</button>
      </form>
      <ul id="memo-list"></ul>
    </main>
    <script type="module" src="./app.js"></script>
  </body>
</html>
```

```css title="/sites/quick-memo/styles.css"
body {
  font-family: system-ui, sans-serif;
  margin: 0;
  padding: 1.5rem;
  background: #0f172a;
  color: #f8fafc;
}
.memo-app {
  max-width: 34rem;
  margin: 0 auto;
}
#memo-form {
  display: flex;
  gap: 0.5rem;
  margin-bottom: 1rem;
}
#memo-input {
  flex: 1;
  padding: 0.5rem;
}
```

<a id="persist-storage"></a>
## 3. Persist Data with `window.txun.storage` & Export with `window.txun.files`

Local sites persist state through [`window.txun.storage`](../api/browser-runtime.md#storage-bridge) (up to 2 MiB per key, 16 MiB total per site, and 1,000 keys; exceeding writes reject with `QuotaExceededError`) and perform user-confirmed file exports through [`window.txun.files`](../api/browser-runtime.md#files-bridge). Below is the type-checked core logic for `app.js`:

```ts title="/sites/quick-memo/app.js (type-checked core logic)" sample="browser-runtime-memo-app"
/** オフライン ToDo / メモアプリ用スクリプト例（app.js）。 */
export interface MemoItem {
  id: string
  text: string
  done: boolean
}

export async function createMemoController(storageKey = 'memo-items') {
  const runtime = window.txun
  if (!runtime) throw new Error('TxunOS local runtime is required')
  const api = runtime

  async function readAll(): Promise<MemoItem[]> {
    const raw = await api.storage.getItem(storageKey)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as unknown
      return Array.isArray(parsed) ? parsed as MemoItem[] : []
    } catch {
      return []
    }
  }

  async function writeAll(items: MemoItem[]): Promise<void> {
    await api.storage.setItem(storageKey, JSON.stringify(items))
  }

  async function addItem(text: string): Promise<MemoItem[]> {
    const items = await readAll()
    const next = [...items, { id: crypto.randomUUID(), text: text.trim(), done: false }]
    await writeAll(next)
    return next
  }

  async function exportBackup(): Promise<boolean> {
    const items = await readAll()
    const res = await api.files.saveFile({
      suggestedName: 'memos-backup.json',
      content: JSON.stringify(items, null, 2),
      mimeType: 'application/json',
      extensions: ['json']
    })
    return res.saved
  }

  return { readAll, addItem, exportBackup }
}
```

<a id="run-and-debug"></a>
## 4. Run in Browser with Live Reload & DevTools

1. On **Browser Home**, click **Open Project Folder** and select `/sites/quick-memo` (or use **Open With → Browser** on `index.html` in Files).
2. The address bar displays `txun://local/txunos-default/sites/quick-memo/~/index.html`, served by the virtual HTTP engine.
3. **Live Reload**: Edit `styles.css` or `index.html` in Text Editor and save (`Ctrl/Cmd+S`). After a short debounce, the Browser tab reloads automatically. Changes saved while the tab or window is hidden are deferred and applied when visible again.
4. **DevTools**: Open DevTools from the toolbar (or press `F12`) to inspect:
   - **Console**: Filter and search logs, warnings, and exceptions.
   - **Network**: Inspect local resource URLs, statuses, and durations.
   - **Application**: View the `memo-items` entry and logical usage inside `window.txun.storage`.
   - **Device**: Test responsive layouts at mobile widths (for example, `390 px`).
5. Optionally open the Site Info popover next to the address bar and click **Register as Project** for one-click launch from Browser Home without creating any files in your source folder.

<a id="manifest-and-webapp"></a>
## 5. Add a Manifest & Register as a Standalone Web App

Create `/sites/quick-memo/manifest.webmanifest`:

```json title="/sites/quick-memo/manifest.webmanifest"
{
  "name": "Quick Memo",
  "short_name": "Memo",
  "description": "Offline memo app running from OPFS",
  "start_url": "/index.html",
  "scope": "/",
  "theme_color": "#0ea5e9"
}
```

1. Click **Register as Web App** in Browser's toolbar and click **Fetch Manifest / Metadata**.
2. Review or customize the app name, description, start page, scope, and theme color, enable **Pin to Taskbar**, and save.
3. Manifest metadata never grants external network or device permissions automatically.

<a id="launch-offline-manage"></a>
## 6. Launch, Use Offline & Manage in Settings

- **Launch**: Open **Quick Memo** from the Launcher or its pinned Taskbar icon. It opens in a dedicated window without an address bar or tab bar and shares the same memos saved in Browser.
- **Offline execution**: Once the OS app shell is cached, disconnect the network and launch Quick Memo again—reading, adding, and persisting memos continues to work offline.
- **Settings management & unregistration**:
  1. Open **Settings → Apps** and filter by **Web Apps** to inspect **Quick Memo**.
  2. Review shared storage usage (counted once, never double-counted with Browser) and four-state permissions.
  3. Click **Unregister** to close any running window via close guards and choose whether to **keep** or **delete** shared site data. Original source files in `/sites/quick-memo/` are always preserved.

For exact API signatures see [Browser Runtime API](../api/browser-runtime.md#overview), and for architectural details see [Local Web Development](../guide/local-web-development.md#overview) and [Web App Registration and Execution](../guide/web-apps.md#overview).

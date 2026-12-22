---
id: guide/web-apps
title: Web App Registration and Execution
description: Register local and external sites as standalone TxunOS Web Apps with Manifest metadata, Launcher and Taskbar integration, scope enforcement, shared storage, and Settings management.
section: guide
order: 13
keywords:
  - Web Apps
  - Web App Manifest
  - Launcher
  - Taskbar
  - Settings
  - AppStorageDescriptor
  - registerApp
  - shared storage
---

<a id="overview"></a>
## Standalone Web Apps Inside TxunOS

Any local website or external website opened in TxunOS Browser can be registered as a **standalone Web App inside TxunOS**, appearing in the Launcher and Taskbar and launching in a dedicated window without an address bar or tab bar.

> [!IMPORTANT]
> This feature is **TxunOS internal app registration**, not native host-OS PWA installation. Registered Web Apps live strictly inside TxunOS and reuse Browser's isolated execution engine.

<a id="registration-and-manifest"></a>
## Registration & Web App Manifest Support

Open the registration dialog from the address bar action or Browser menu. Duplicate registrations for the same normalized `siteId` are avoided; registering an existing site updates its record instead.

- **Web App Manifest extraction**: For local sites (`<link rel="manifest">`, `/manifest.webmanifest`, `/manifest.json`, and HTML metadata), Browser reads:
  - `name` / `short_name`
  - `description`
  - `start_url`
  - `scope`
  - `theme_color` (validated hex `#RGB` / `#RRGGBB` only)
  - `icons` (converted to size-capped safe image Data URLs)
- **Manual registration & editing**: Sites without a Manifest—or external sites whose Manifest cannot be fetched due to CORS—can always be registered and edited manually (name, description, icon, start URL, scope, and theme color).
- **No automatic permissions**: Manifest fields never grant JavaScript, external network origins, camera, microphone, or storage permissions automatically.

<a id="window-launcher-taskbar"></a>
## Standalone Window, Launcher & Taskbar

Registered Web Apps use Core's generic dynamic app registration API ([`useDesktopStore().registerApp()`](../api/window-manager.md#desktop-store)) with `origin: 'dynamic'` and `appType: 'web-app'`.

- **Launcher & Spotlight**: Dynamic Web Apps appear alongside standard apps and support folder organization and instant search.
- **Taskbar pinning**: `useDesktopStore().pinnedAppIds` is the single source of truth for Taskbar pinning across context menus, Browser settings, and Settings -> Apps.
- **Built-in app protection**: Dynamic IDs use the `webapp:<uuid>` prefix and Core prevents dynamic registration or unregistration from colliding with, overwriting, or removing built-in apps.
- **Browser-independent Core contract**: `@txun/core` and `@txun/settings` do not depend on `@txun/browser`. Any layer can integrate with Settings -> Apps via [`AppStorageDescriptor`](../api/window-manager.md#desktop-store):

```ts title="Generic dynamic app registration on @txun/core" sample="dynamic-app-registration"
/** Core の汎用動的アプリ登録とタスクバーピン留め（Browser 非依存）。 */
export function registerCustomDynamicApp(scopeKey: string) {
  const desktop = useDesktopStore()

  const stopHookDispose = registerStorageStopHook(async (scopeId) => {
    if (scopeId !== scopeKey) return true
    // 共有スコープ削除前に独自の進行中セッションを安全に停止
    return true
  })

  desktop.registerApp({
    id: 'dynamic:sample-tool',
    origin: 'dynamic',
    appType: 'web-app',
    name: 'Sample Tool',
    nameKey: '',
    icon: 'i-lucide-app-window',
    themeColor: '#0ea5e9',
    component: 'AppsSampleTool',
    defaultWidth: 840,
    defaultHeight: 600,
    multiInstance: true,
    category: 'utility',
    storage: {
      storageKey: scopeKey,
      shared: true,
      canClearData: true,
      canDeleteDataOnUnregister: true,
      clearData: targetDesktop => resetStorageScope(targetDesktop, scopeKey, ['dynamic:sample-tool']),
      unregister: async ({ deleteSiteData }) => {
        if (deleteSiteData) {
          const cleared = await resetStorageScope(desktop, scopeKey, ['dynamic:sample-tool'])
          if (!cleared) return false
        }
        desktop.unregisterApp('dynamic:sample-tool')
        stopHookDispose()
        return true
      }
    }
  }, { replace: true })

  desktop.pinAppToTaskbar('dynamic:sample-tool')
}
```

<a id="scope-and-navigation"></a>
## Scope Validation & Navigation Constraints

Both `start_url` and `scope` are validated on registration and navigation:

- **Local Web App start page & SPA entry HTML**: When `start_url` points to an explicit HTML file (such as `/app.html`), that file is used as the SPA fallback entry page. When `start_url` points to a virtual route (such as `/dashboard`), TxunOS resolves the site's registered project `entryPage` (or defaults to `/index.html`) separately from the current route so SPA Web Apps launch and reload virtual start routes reliably.
- **Local Web App out-of-scope transitions**: When an in-site link or History API update targets a path outside `scope`, or points to an external `http(s)://` URL, the standalone window stays on the current page and presents an **Out-of-Scope banner** offering to open the target in a regular TxunOS Browser tab (never leaving TxunOS for the host browser).
- **External Web Apps**: External sites run inside an opaque-origin sandbox iframe (`allow-same-origin` omitted) to protect the TxunOS host origin. Consequently, internal link navigations or redirects inside an external iframe cannot be observed. Scope enforcement applies strictly to `start_url` and TxunOS-initiated transitions, and this limitation is disclosed in the Site Info panel.

<a id="permissions-and-shared-storage"></a>
## Site Permissions & Shared Storage

Browser and standalone Web Apps share **site permissions** and **local persistent data ([`window.txun.storage`](../api/browser-runtime.md#storage-bridge))** per normalized `siteId`, while keeping browsing history and window state separate (standalone Web App visits are not written to Browser history).

- **Four-state permissions**: Both Site Info and Settings -> Apps distinguish `Allowed`, `Blocked`, `Unavailable (sandbox restriction)`, and `Requires host permission`.
- **Atomic shared storage quotas**: Per-site limits (**2 MiB** per key, **16 MiB** total per site, **1,000 keys** max) are enforced atomically under exclusive Web Locks (`storageLock`), preventing quota races across concurrent Browser tabs, standalone Web Apps, and multiple host browser tabs.
- **No double counting**: Settings deduplicates storage usage by `storageKey` so shared site data is counted once across Browser and standalone Web Apps.
- **Cross-tab safe deletion**: Clearing shared site data invokes [`resetStorageScope`](../api/devices-storage.md#desktop-storage) and [`registerStorageStopHook`](../api/devices-storage.md#desktop-storage) to block new launches, session restore, tab duplication, tab moves, and navigation across all tabs while stopping active Web App windows and Browser local sessions through close guards. Cancelling or vetoing any close guard aborts deletion cleanly.

<a id="settings-management"></a>
## Managing & Unregistering from Settings

Settings -> Apps distinguishes standard built-in apps from dynamic Web Apps with filters and badges:

- **Inspection**: View app type, target site / start URL, four-state permissions, Taskbar pin toggle, and logical storage size.
- **Unregistration**:
  - Closes running instances of the Web App through close guards and cleans up Launcher folders and `pinnedAppIds`.
  - For local Web Apps, asks whether to **keep** or **delete** shared site data.
  - **Original files preserved**: Neither clearing site data nor unregistering a Web App ever deletes original HTML/CSS/JS source files on OPFS or external drives.
  - **Retained & unregistered site data**: Local site data retained after unregistration—or created by unregistered local sites—remains visible, measurable, and deletable under Settings Storage extra scopes and Browser Site settings.

For an end-to-end walkthrough from creating files to launching and managing a Web App, see [Building a Local Web App](../cookbook/local-web-app.md#prepare-project).

---
id: guide/gallery
title: Gallery and app storage
description: Browse photos and videos, manage local storage and integrate a media layer.
section: guide
order: 11
keywords:
  - Gallery
  - useThumbnail
  - useAppStorage
  - Camera
  - AppMeta
---

<a id="upgrade"></a>
## Before upgrading

Save drafts to a drive in the previous version first. The new storage format starts empty. The one-time cleanup removes old app settings, history, bookmarks, file favorites, calendar events, notes, whiteboard, editor drafts and recovery sessions, saved Docs and app caches. It preserves saved files, internal drives, mount registrations, OS settings, virtual desktops and Intent defaults. Cleanup targets known keys and stores only. A completed upgrade never repeats for that base path.

<a id="browse"></a>
## Photos and videos

Open Gallery to browse Pictures and Videos. Use + by Folders to include another internal or external folder. Open folder browses without registering. Removing a folder or album keeps the files. Search by path, tag or album and combine filters for drive, dates, type, extension, KiB and minimum megapixels. The default Captured (indexed) order uses a known capture time and falls back to modification time. A name search does not request a full metadata pass.

A minimum MP filter, capture date range or explicit Captured sort also checks unseen candidates, two at a time. The footer reports remaining work and failures as results change. Gallery reads dimensions and supported EXIF from the first 256 KiB of images. Video probes request metadata only and use modification time for dates. Changing criteria or folders, minimizing or closing cancels the pass. Results and failures persist per version. Update a file or clear the Gallery cache to retry.

Each favorite, tag or album record uses a normalized FileRef key in user data. Gallery checks those references even after eviction or a move outside the registered folders. Unavailable means the drive or permission needs attention. Reconnect or grant access and refresh. For Missing file after an external move, use Relink to select a replacement. Its existing classifications are merged with the old ones. A confirmed file deletion inside TxunOS removes the classification.

Select a tile for the viewer. Arrow keys change items, Escape closes, drag pans, the wheel zooms and Fit resets. Slides skip videos. Use the video controls to play. Details reads GPS on demand. Select or Ctrl-click for batch actions. Tag one item to replace its tags or tag a selection to add tags. Album removal only changes membership. Delete files permanently removes originals. Moving within TxunOS carries classifications. Copies start unclassified.

Files and file dialogs share the Thumbnails switch in sort options. Camera writes photos and recordings under Pictures/Camera and Videos/Camera. Choose a folder for either and retry or download after a failure. Open latest uses Intent. In Settings → Apps, inspect an app, manage defaults or select Storage. Measure usage explicitly for drive and shell totals. Shared previews count once. Logical sizes exclude database overhead and can differ from browser quota estimates.

<a id="contract"></a>
## Layer contract

Use Core from this revision in a Nuxt 4 host with Pinia, Nuxt UI and i18n. Add @txun/core and optionally @txun/gallery to extends. Register the layer component in a plugin with registerApp. AppMeta accepts description with ja and en, package with name and version from package.json, developer, license, website, repository and documentation. Links use Intent. Gallery registers lower priority open handlers and does not edit preferences.

Acquire useAppStorage(appId) before asynchronous work. Store user records as JSON in data and rebuildable indexes in cache. Use transaction for atomic record batches with optional expected values. Omit value to delete. writeStream commits an OPFS file after successful close. Handle quota, permission and abort errors and retain unsaved content. Use a FileRef for drive files. Keep useDesktopStorage for OS state.

Deleting user data asks all running windows to close through their guards. Cancellation or failure stops deletion. Clearing cache keeps windows running. Old writers fail with AbortError. Subscribe with onStorageClear to cancel outstanding work, release state and reacquire storage for new requests. Settings requires Web Locks, BroadcastChannel and localStorage for deletion. New tabs also block launches during deletion. After the initiating tab closes, peers check the committed generation under the released lock before resuming.

Use [the preview example](../api/devices-storage.md#shared-previews) for an external layer. Request visible entries first. Abort on hide, navigation and disposal. Release object URLs after use. The queue accepts 160 waiting requests and runs three images and one video per shell. Unsupported media, oversized images and timeouts show icons. WebP thumbnails have a 256 px long edge and share a 256 MiB default OPFS budget with LRU eviction.

<a id="performance"></a>
## Measurements

Chromium used two internal drives with 9,000 JPEGs and 1,000 WebM videos, including 24 MP and 4K fixtures. The initial test showed the first tile after 565 ms and completed the cold scan in 8.3 s. Timings depend on the machine. The review report records warm runs, scrolling and remaining limits.

In a single foreground tab, warm display took 394 ms and search 77 ms. Scrolling averaged 58.5 fps and fast scrolling 58.1 fps. At 4× CPU slowdown display took 629 ms, search 127 ms and scrolling averaged 23.5 fps. Headless Chromium 156 on two vCPUs missed the 60 fps target over 120 frames. The grid held 25–35 tiles.

The PR 49 rerun with the same fixture measured 295 ms warm launch, 70 ms indexed search and 59.5 / 59.0 fps ordinary / fast scrolling. At 390 × 844 it measured 305 ms, 76 ms and 59.5 / 60.0 fps. During the first index recheck ordinary scrolling fell to 52.6 fps. These timings exclude a requested scan for missing metadata.

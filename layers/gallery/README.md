# @txun/gallery

Add `@txun/core` and `@txun/gallery` from the same revision to a Nuxt 4 host's
`extends` array. Enable Nuxt UI, Pinia and i18n. Serve over HTTPS or localhost
for OPFS. No other app layer is required.

Browse Pictures and Videos or add folders from other drives. Albums and tags
refer to files. Removing library folders or album entries preserves originals.
The gallery cache contains a rebuildable index. Shared thumbnails have a
separate 256 MiB budget. EXIF is parsed on demand with exifr.

[日本語ガイド](../../docs/ja/guide/gallery.md) · [English guide](../../docs/en/guide/gallery.md)

Classifications retain a FileRef independently of the index. Reconnect unavailable drives or relink missing items after an external move. Explicit capture-date sorting, capture ranges and resolution filters check unseen candidates in the background. The default order uses indexed dates.

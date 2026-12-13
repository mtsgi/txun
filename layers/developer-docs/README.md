# @txun/developer-docs

TxunOS launcher app with Japanese and English guides, API reference, and cookbook.
The distribution includes the compiled docs and search data.

Install the Developer Docs and Core tarballs from the same TxunOS commit in a
Nuxt 4 host configured with Nuxt UI and Pinia. Add `@txun/core` and
`@txun/developer-docs` to the host's `extends` array. The built-in launcher
registers the app automatically. Offline restart also requires a host PWA
that caches its shell. The TxunOS distribution provides that integration.

The npm registry's Core 1.0.0 predates the Intent APIs used by this layer.
See the repository's Developer Docs contribution guide for packaging and
verification instructions.

## App storage

Verified bundles use the developer-docs data namespace and private OPFS files. Clearing data removes saved editions. The shell cache remains available.

[更新前の注意事項](../../docs/ja/guide/gallery.md#upgrade) · [Upgrade notice](../../docs/en/guide/gallery.md#upgrade)

---
id: api/intent
title: Intent System
description: API reference for useIntent, useAppIntent, useIntentStore, IntentRule, and generic IntentUrlCondition routing including txun://docs/... URLs.
section: api
order: 4
apiGroup: intent
keywords:
  - useIntent
  - useAppIntent
  - useIntentStore
  - IntentRule
  - IntentUrlCondition
  - txun://docs
---

<a id="url-patterns"></a>
## Generic URL Pattern Conditions & Specificity

In addition to filenames, extensions, and MIME types, `IntentRule` supports `urls` (`IntentUrlCondition[]`) to match URLs by scheme, an optional host, and an optional segment-boundary path prefix that requires a host.

- `Browser` uses the existing HTTP(S) URL association so standard web browsing remains isolated.
- `Developer Docs` declares `{ scheme: 'txun', host: 'docs' }`, handling `txun://docs/<page-id>#<anchor>` via existing the `open` action and `url` items.
- Apps declaring explicit `urls` are excluded when the incoming scheme/host does not match, ensuring uninstalled layers or malformed URLs safely resolve to `no-candidate` instead of falling through to Browser.

<a id="receiving-intents"></a>
## Receiving Intents & Window Lifecycle

Register a receiver inside `<script setup>` with `useAppIntent(props.windowId, receiver)`. The provided `AbortSignal` aborts automatically if the window closes while handling an async Intent.

See the [Intent Integration Cookbook](../cookbook/intent-integration.md#declaring-rules) for verified end-to-end snippets.

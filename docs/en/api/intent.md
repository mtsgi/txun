---
id: api/intent
title: Intent System
description: API reference for useIntent, useAppIntent, useIntentStore, IntentRule, and generic IntentUrlPattern routing including txun://docs/... URLs.
section: api
order: 4
apiGroup: intent
keywords:
  - useIntent
  - useAppIntent
  - useIntentStore
  - IntentRule
  - IntentUrlPattern
  - txun://docs
---

<a id="url-patterns"></a>
## Generic URL Pattern Conditions & Specificity

In addition to filenames, extensions, and MIME types, `IntentRule` supports `urlPatterns` (`IntentUrlPattern[]`) to match URLs by scheme, optional host, and optional segment-boundary path prefix.

- `Browser` declares `http` and `https` schemes so standard web browsing remains isolated.
- `Developer Docs` declares `{ scheme: 'txun', host: 'docs' }`, handling `txun://docs/<page-id>#<anchor>` via existing `open` / `view` actions and `url` items.
- Apps declaring explicit `urlPatterns` are excluded when the incoming scheme/host does not match, ensuring uninstalled layers or malformed URLs safely resolve to `no-candidate` instead of falling through to Browser.

<a id="receiving-intents"></a>
## Receiving Intents & Window Lifecycle

Register a receiver inside `<script setup>` with `useAppIntent(props.windowId, receiver)`. The provided `AbortSignal` aborts automatically if the window closes while handling an async Intent.

See the [Intent Integration Cookbook](../cookbook/intent-integration.md#declaring-rules) for verified end-to-end snippets.

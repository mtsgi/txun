---
title: "Intent dispatch and reception"
description: "Declare app capabilities, resolve candidates and deliver data to a window."
order: 130
---

# Intent dispatch and reception

<a name="registration"></a>

## Declare receiver rules

Set `AppMeta.intents` with actions, an item kind and a window policy. File declarations support names, extensions, MIME types and priority. A rule may allow batching. URL declarations use `urls: [{ scheme, host?, pathPrefix? }]`. Scheme and host are case-insensitive. A path prefix requires a host and matches whole path segments. A URL rule with no condition is the legacy HTTP(S) association. Custom schemes require an explicit matching declaration.

<a name="dispatch"></a>

## Resolve and dispatch

Use `useIntent(sourceWindowId)` from the sender. `resolveCandidates` inspects registered capabilities. `dispatchIntent` resolves current file metadata, considers saved associations and can ask the user to choose. Inspect the returned item results in input order, including `no-candidate`, `cancelled`, `failed` and `delivered`. Preference persistence failures are reported separately as `preferenceError`.

<a name="receive"></a>

## Receive and reuse

Use `useAppIntent(windowId, receive, ready?)` in the app component setup. Await startup in the optional readiness callback, and check the receiver's abort signal before applying asynchronous results. Delivery can reuse a window on the active desktop or across desktops, depending on the user's preference. A successful dispatch records delivery to the receiver. The receiving app owns presentation and subsequent work.

<a name="docs-url"></a>

## Open Developer Docs

Send `open` with a URL item such as `txun://docs/api/filesystem#operations`. In Terminal use `intent open txun://docs/api/filesystem#operations`. The page ID is stable across locales. The Layer must be present in the host; HTTP(S) continue to use the browser association. See the [complete recipe](../cookbook/intents.md).

<a name="reference"></a>

## Generated reference

Core declarations and selected public members from the current source revision.

<!-- docs-api: intent -->

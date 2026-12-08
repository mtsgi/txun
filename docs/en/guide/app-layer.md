---
title: "Create and distribute an app layer"
description: "Register an app, implement its window, and test a package in another host."
order: 40
---

# Create and distribute an app layer

<a name="create"></a>

## Create and register

Place your app at `app/components/apps/YourApp.vue` and receive a `windowId: string` prop. Register a global component with the `Apps` prefix and match its name in `AppMeta.component`. In `app/plugins/register-your-app.ts`, call `useDesktopStore().registerApp` with a unique ID, `apps.*` label key, a Lucide icon and a default window size. Add locale files for both languages. [Try the minimal example](../cookbook/minimal-app.md).

<a name="distribution"></a>

## Package and install

Set the package name, version, peer dependencies, and the `files` allowlist. Include its license, README, Nuxt config, runtime app files, messages and any required build outputs. Run the pack check and install the resulting tarball into a separate Nuxt host. List Core and the app in `extends` and confirm launcher registration. For Developer Docs, use the Core tarball built from the same source revision.

<a name="lifecycle"></a>

## Window lifecycle

Scope asynchronous work and subscriptions to the component and unsubscribe on disposal. Windows that declare Intent receivers retain their instance when minimized or moved off the active desktop. Other windows can unmount when their desktop stops being visible. Persist settings and user data that should survive closure. The [window reference](../api/windows.md#lifecycle) covers window reuse.

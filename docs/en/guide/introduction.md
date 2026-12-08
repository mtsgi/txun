---
title: "Introduction"
description: "Understand the browser desktop and its layer boundaries."
order: 10
---

# Introduction

<a name="architecture"></a>

## Design

TxunOS is a Nuxt 4 single-page application. The Core layer supplies the shell, window manager, launcher, virtual desktops, shared dialogs and state. Each built-in app registers itself with the desktop store. A host chooses the layers it needs in its Nuxt configuration.

<a name="browser"></a>

## Browser boundaries

Applications run in the host's browser context and share its origin. OPFS and IndexedDB use browser storage, and external hardware and directories require the permissions offered by the browser. App layers are trusted host code. Window boundaries manage presentation and lifecycle. See [filesystem](../api/filesystem.md) and [devices](../api/devices.md).

<a name="next"></a>

## Start developing

Follow [setup](setup.md), then review [workspaces and layers](architecture.md).

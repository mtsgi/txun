---
title: "UI, localization and layout"
description: "Build a TxunOS app with Nuxt UI, container queries and i18n."
order: 50
---

# UI, localization and layout

<a name="ui"></a>

## Controls and accessibility

Prefer Nuxt UI controls such as `UButton`, `UInput`, `UTabs` and `UDropdownMenu`. Use semantic colors and Nuxt UI variables for both themes. Label icon-only actions and keep them operable with the keyboard. Use [shared dialogs](../api/dialogs.md) for window-scoped prompts and confirmations.

<a name="responsive"></a>

## Window size

Core sets `container-type: inline-size` on the window content. Use container queries around 520px or 480px for stacking app panels and simplifying toolbars. Use viewport media queries for device-wide shell behavior. See the [responsive recipe](../cookbook/responsive.md).

<a name="i18n"></a>

## Locale and theme

Keep `i18n/locales/ja.json` and `en.json` under the app layer and use `apps.<appId>.*` keys. Use `$t` in templates and `useI18n().t` in setup. System settings should use `useWindowManager().setLocale` and `setTheme` so the runtime and the desktop store stay synchronized.

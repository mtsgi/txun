---
title: "Persist app settings"
description: "Read and write application preferences in desktop storage."
order: 240
---

# Persist app settings

<a name="example"></a>

## Persist a wrap preference

Use an app-specific key and keep defaults in setup. After a failed write, let the caller report the error before reflecting the saved setting.

```ts docs/examples/ExampleNotesApp.vue sample=state
const { loadState, saveState } = useDesktopStorage()
const storageKey = 'app:example-notes:settings'
const settings = ref({ wrap: true })

onMounted(async () => {
  settings.value = await loadState<typeof settings.value>(storageKey) ?? settings.value
})

async function setWrap(wrap: boolean): Promise<void> {
  const next = { ...settings.value, wrap }
  await saveState(storageKey, next)
  settings.value = next
}
```

<a name="migration"></a>

## Evolve settings

When adding fields, merge loaded data with defaults and validate untrusted or old values. If saving rapidly from UI changes, serialize writes or debounce the user action.

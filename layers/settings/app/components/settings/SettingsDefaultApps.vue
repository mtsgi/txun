<script setup lang="ts">
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'
import { useIntentStore } from '#layers/txunos-core/app/stores/intent'
import type { IntentReuseScope } from '#layers/txunos-core/app/stores/intent'
import { declaredIntentKeys, intentFormatLabel, intentKeyId, matchingIntentKeys, preferredIntentCandidate, resolveIntentCandidates } from '#layers/txunos-core/app/utils/intent'
import type { IntentKey } from '#layers/txunos-core/app/utils/intent'

const { windowId } = defineProps<{ windowId: string }>()
const desktop = useDesktopStore()
const store = useIntentStore()
const dialog = useWindowDialog(windowId)
const { t, te } = useI18n()
const search = ref('')
const loading = ref(true)
const busy = ref(false)
const error = ref(false)

const scopes = computed(() => [
  { value: 'current' as const, label: t('apps.settings.intent.currentDesktop') },
  { value: 'all' as const, label: t('apps.settings.intent.allDesktops') }
])

function label(key: IntentKey): string {
  const actionKey = `core.desktop.intent.action.${key.action}`
  return [
    te(actionKey) ? t(actionKey) : key.action,
    t(`core.desktop.intent.kind.${key.kind}`),
    intentFormatLabel(key)
  ].filter(Boolean).join(' · ')
}

const rows = computed(() => {
  const keys = new Map<string, IntentKey>()
  for (const app of desktop.apps) {
    for (const rule of app.intents ?? []) {
      for (const action of rule.actions) {
        for (const key of declaredIntentKeys(action, rule)) keys.set(intentKeyId(key), key)
      }
    }
  }
  for (const { key } of store.preferences.defaults) keys.set(intentKeyId(key), key)

  const term = search.value.trim().toLocaleLowerCase()
  return [...keys].map(([id, key]) => {
    const matchingKeys = matchingIntentKeys(key)
    const candidates = resolveIntentCandidates(desktop.apps, matchingKeys)
    const stored = store.preferences.defaults.find(entry => intentKeyId(entry.key) === id)
    const effective = preferredIntentCandidate(candidates, matchingKeys, store.preferences.defaults)
    const app = effective?.app
    const name = app ? te(app.nameKey) ? t(app.nameKey) : app.name : t('apps.settings.intent.ask')
    const unavailable = Boolean(stored && !candidates.some(candidate => candidate.app.id === stored.appId))
    return { id, key, name, icon: app?.icon, label: label(key), stored, candidates, unavailable }
  }).filter(row => [row.label, row.key.action, row.key.value, row.name, row.stored?.appId]
    .some(value => value?.toLocaleLowerCase().includes(term)))
    .sort((a, b) => Number(b.key.action === 'open') - Number(a.key.action === 'open') || a.label.localeCompare(b.label))
})

async function save(operation: () => Promise<void>): Promise<void> {
  if (busy.value) return
  busy.value = true
  error.value = false
  try {
    await operation()
  } catch {
    error.value = true
  } finally {
    busy.value = false
  }
}

async function change(row: typeof rows.value[number]): Promise<void> {
  const selection = await store.choose({
    sourceWindowId: windowId,
    label: row.label,
    candidates: row.candidates,
    mode: 'settings'
  })
  if (selection && desktop.getWindowById(windowId)) {
    await save(() => store.setDefaults([{ key: row.key, appId: selection.appId }]))
  }
}

async function resetAll(): Promise<void> {
  const confirmed = await dialog.confirm({ title: t('apps.settings.intent.resetAll'), description: t('apps.settings.intent.confirmReset'), destructive: true })
  if (confirmed && desktop.getWindowById(windowId)) await save(() => store.resetDefaults())
}

function setScope(scope: IntentReuseScope): void {
  void save(() => store.setScope(scope))
}

onMounted(async () => {
  await store.initialize().catch(() => {
    error.value = true
  })
  loading.value = false
})
</script>

<template>
  <div class="min-w-0 space-y-5 p-5">
    <UFormField :label="t('apps.settings.intent.reuseScope')">
      <USelect
        :items="scopes"
        :model-value="store.preferences.scope"
        :disabled="loading || busy"
        class="max-w-full"
        @update:model-value="setScope"
      />
    </UFormField>

    <div class="flex flex-wrap items-center gap-2">
      <UInput
        v-model="search"
        :placeholder="t('apps.settings.intent.search')"
        :aria-label="t('apps.settings.intent.search')"
        class="min-w-0 flex-1"
        icon="i-lucide-search"
      />
      <UButton
        color="neutral"
        variant="soft"
        :label="t('apps.settings.intent.resetAll')"
        :disabled="loading || busy || !store.preferences.defaults.length"
        @click="resetAll"
      />
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="soft"
      :description="t('core.desktop.intent.saveFailed')"
    />

    <USkeleton
      v-if="loading"
      class="h-12"
    />
    <p
      v-else-if="!rows.length"
      class="text-sm text-muted"
    >
      {{ t('apps.settings.intent.empty') }}
    </p>
    <ul
      v-else
      class="divide-y divide-default"
    >
      <li
        v-for="row in rows"
        :key="row.id"
        class="flex flex-wrap items-center gap-2 py-2"
      >
        <div class="min-w-0 grow basis-40">
          <p class="wrap-anywhere font-medium">
            {{ row.label }}
          </p>
          <p class="flex items-center gap-1 text-sm text-muted">
            <UIcon
              v-if="row.icon"
              :name="row.icon"
              class="size-4 shrink-0"
            />
            {{ row.name }}
          </p>
          <p
            v-if="row.unavailable"
            class="wrap-anywhere text-sm text-warning"
          >
            {{ t('apps.settings.intent.unavailable', { app: row.stored?.appId }) }}
          </p>
        </div>
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          :disabled="busy || !row.candidates.length"
          :label="t('apps.settings.intent.change')"
          @click="change(row)"
        />
        <UButton
          v-if="row.stored"
          size="sm"
          color="neutral"
          variant="ghost"
          :disabled="busy"
          :label="t('apps.settings.intent.reset')"
          @click="save(() => store.resetDefaults(row.id))"
        />
      </li>
    </ul>
  </div>
</template>

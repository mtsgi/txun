<script setup lang="ts">
import { useDesktopStore } from '#layers/txunos-core/app/stores/desktop'
import { useIntentStore } from '#layers/txunos-core/app/stores/intent'
import type { IntentReuseScope } from '#layers/txunos-core/app/stores/intent'
import { declaredIntentKeys, intentFormatLabel, intentKeyId, intentMimeCategory, matchingIntentKeys, preferredIntentCandidate, resolveIntentCandidates } from '#layers/txunos-core/app/utils/intent'
import type { IntentAction, IntentKey } from '#layers/txunos-core/app/utils/intent'

const { windowId } = defineProps<{ windowId: string }>()
const desktop = useDesktopStore()
const store = useIntentStore()
const dialog = useWindowDialog(windowId)
const { t, te } = useI18n()
const search = ref('')
const activeAction = ref<IntentAction>('open')
const format = ref<IntentKey['format'] | 'all'>('all')
const loading = ref(true)
const busy = ref(false)
const error = ref(false)

const scopes = computed(() => [
  { value: 'current' as const, label: t('apps.settings.intent.currentDesktop') },
  { value: 'all' as const, label: t('apps.settings.intent.allDesktops') }
])

const formats = computed(() => [
  { value: 'all' as const, label: t('apps.settings.intent.formatAll') },
  { value: 'extension' as const, label: t('apps.settings.intent.formatExtension') },
  { value: 'mime' as const, label: t('apps.settings.intent.formatMime') },
  { value: 'filename' as const, label: t('apps.settings.intent.formatFilename') },
  { value: 'url' as const, label: t('apps.settings.intent.formatUrl') },
  { value: 'kind' as const, label: t('apps.settings.intent.formatKind') }
])

function actionLabel(action: IntentAction): string {
  const key = `core.desktop.intent.action.${action}`
  return te(key) ? t(key) : action
}

const associations = computed(() => {
  const keys = new Map<string, IntentKey>()
  for (const app of desktop.apps) {
    for (const rule of app.intents ?? []) {
      for (const action of rule.actions) {
        for (const key of declaredIntentKeys(action, rule)) {
          keys.set(intentKeyId(key), key)
          const category = intentMimeCategory(key)
          if (category) keys.set(intentKeyId(category), category)
        }
      }
    }
  }
  for (const { key } of store.preferences.defaults) keys.set(intentKeyId(key), key)
  return keys
})

const actionTabs = computed(() => {
  const actions = new Set<IntentAction>(['open'])
  for (const key of associations.value.values()) actions.add(key.action)
  const standard: IntentAction[] = ['open', 'view', 'edit', 'play']
  return [...standard.filter(action => actions.has(action)), ...[...actions].filter(action => !standard.includes(action)).sort()]
    .map(value => ({ value, label: actionLabel(value) }))
})

watch(actionTabs, (tabs) => {
  if (!tabs.some(tab => tab.value === activeAction.value)) activeAction.value = 'open'
})

const rows = computed(() => {
  const term = search.value.trim().toLocaleLowerCase()
  return [...associations.value]
    .filter(([, key]) => key.action === activeAction.value && (format.value === 'all' || key.format === format.value))
    .map(([id, key]) => {
      const matchingKeys = matchingIntentKeys(key)
      const candidates = resolveIntentCandidates(desktop.apps, matchingKeys)
      const stored = store.preferences.defaults.find(entry => intentKeyId(entry.key) === id)
      const app = preferredIntentCandidate(candidates, matchingKeys, store.preferences.defaults)?.app
      const category = key.format === 'mime' && key.value.includes('*')
      const name = app
        ? te(app.nameKey) ? t(app.nameKey) : app.name
        : t(category ? 'apps.settings.intent.automatic' : 'apps.settings.intent.ask')
      const label = intentFormatLabel(key) || t(`core.desktop.intent.kind.${key.kind}`)
      const unavailable = Boolean(stored && !candidates.some(candidate => candidate.app.id === stored.appId))
      return { id, key, name, icon: app?.icon, label, stored, candidates, unavailable }
    })
    .filter(row => [row.label, row.name, row.stored?.appId].some(value => value?.toLocaleLowerCase().includes(term)))
    .sort((a, b) => a.label.localeCompare(b.label))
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
    label: `${actionLabel(row.key.action)} · ${row.label}`,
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
    <UAlert
      v-if="error"
      color="error"
      variant="soft"
      :description="t('core.desktop.intent.saveFailed')"
    />

    <UTabs
      v-model="activeAction"
      :items="actionTabs"
      :ui="{ root: 'min-w-0', list: 'self-start max-w-full overflow-x-auto justify-start', trigger: 'flex-none' }"
    >
      <template #content>
        <div class="space-y-3 pt-2">
          <div class="flex flex-wrap items-center gap-2">
            <UInput
              v-model="search"
              :placeholder="t('apps.settings.intent.search')"
              :aria-label="t('apps.settings.intent.search')"
              class="min-w-24 flex-1"
              icon="i-lucide-search"
            />
            <USelect
              v-model="format"
              :items="formats"
              :aria-label="t('apps.settings.intent.filterFormat')"
              class="max-w-full"
            />
            <UButton
              color="neutral"
              variant="soft"
              :label="t('apps.settings.intent.resetAll')"
              :disabled="loading || busy || !store.preferences.defaults.length"
              @click="resetAll"
            />
          </div>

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
              class="association-row py-1.5"
            >
              <span class="min-w-0 wrap-anywhere font-medium">
                {{ row.label }}
              </span>
              <div class="min-w-0 text-sm text-muted">
                <span class="flex items-center gap-1 wrap-anywhere">
                  <UIcon
                    v-if="row.icon"
                    :name="row.icon"
                    class="size-4 shrink-0"
                  />
                  {{ row.name }}
                </span>
                <p
                  v-if="row.unavailable"
                  class="wrap-anywhere text-warning"
                >
                  {{ t('apps.settings.intent.unavailable', { app: row.stored?.appId }) }}
                </p>
              </div>
              <div class="flex items-center justify-end gap-1">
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
                  icon="i-lucide-rotate-ccw"
                  :aria-label="t('apps.settings.intent.reset')"
                  :title="t('apps.settings.intent.reset')"
                  :disabled="busy"
                  @click="save(() => store.resetDefaults(row.id))"
                />
              </div>
            </li>
          </ul>
        </div>
      </template>
    </UTabs>

    <div class="border-t border-default pt-4">
      <UFormField :label="t('apps.settings.intent.reuseScope')">
        <USelect
          :items="scopes"
          :model-value="store.preferences.scope"
          :disabled="loading || busy"
          class="max-w-full"
          @update:model-value="setScope"
        />
      </UFormField>
    </div>
  </div>
</template>

<style scoped>
.association-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.5rem;
}
</style>

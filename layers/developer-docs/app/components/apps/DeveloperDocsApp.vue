<script setup lang="ts">
import DocsReader from '../../../generated/viewer/DocsReader.vue'
import { readDocsIntentUrl } from '../../../generated/viewer/location'
import type { DocsBundle, DocsLocation } from '../../../generated/viewer/types'
import { downloadDocs, readDocsManifest, readSavedDocs, saveDocs } from '../../offline'
import { prepareDocsShell } from '../../shell-cache'

const { windowId } = defineProps<{ windowId: string }>()
const { t, locale, loadLocaleMessages } = useI18n()
const nuxt = useNuxtApp()
const { app } = useRuntimeConfig()
const activeLocale = computed(() => locale.value === 'en' ? 'en' : 'ja')
const bundle = useState<DocsBundle | undefined>('developer-docs:bundle')
const status = useState<'idle' | 'loading' | 'ready' | 'failed'>('developer-docs:status', () => 'idle')
const progress = useState('developer-docs:progress', () => 0)
const location = ref<DocsLocation>({ pageId: 'index' })
const intentLocation = ref<DocsLocation>()
const notice = ref<'invalid' | 'missingPage' | 'missingAnchor'>()

function href({ pageId, anchor }: DocsLocation): string {
  return `txun://docs/${pageId}${anchor ? '#' + anchor : ''}`
}

function navigate(next: DocsLocation): void {
  const pages = bundle.value?.editions[activeLocale.value].pages
  const page = pages?.find(item => item.id === next.pageId)
  if (!page) {
    if (pages) notice.value = 'missingPage'
    return
  }
  if (next.anchor && !page.headings.some(heading => heading.id === next.anchor)) {
    notice.value = 'missingAnchor'
    location.value = { pageId: next.pageId }
    return
  }
  notice.value = undefined
  location.value = next
}

watch(bundle, () => {
  if (intentLocation.value) {
    navigate(intentLocation.value)
    intentLocation.value = undefined
  } else if (bundle.value && !bundle.value.editions[activeLocale.value].pages.some(page => page.id === location.value.pageId)) {
    location.value = { pageId: 'index' }
  }
})

useAppIntent(windowId, ({ items }, signal) => {
  for (const item of items) {
    if (signal.aborted || item.kind !== 'url') continue
    const parsed = readDocsIntentUrl(item.url)
    if (!parsed) {
      notice.value = 'invalid'
      intentLocation.value = undefined
    } else if (bundle.value) {
      navigate(parsed)
    } else {
      intentLocation.value = parsed
    }
  }
})

async function refresh(): Promise<void> {
  if (status.value === 'loading') return
  status.value = 'loading'
  progress.value = 0
  const scope = new URL(app.baseURL.endsWith('/') ? app.baseURL : app.baseURL + '/', window.location.origin)
  const loadTranslations = () => nuxt.runWithContext(() => Promise.all([loadLocaleMessages('ja'), loadLocaleMessages('en')]))
  const shellReady = prepareDocsShell(scope, loadTranslations).catch(() => false)
  let hasCompleteBundle = false
  let updateFailed = false

  const update = async (): Promise<void> => {
    const saved = await readSavedDocs(scope).catch(() => undefined)
    if (saved) {
      bundle.value = saved.data
      hasCompleteBundle = true
    }
    if (!navigator.onLine) return
    const manifest = await readDocsManifest(scope)
    if (manifest.digest === saved?.digest) return
    const fetched = await downloadDocs(scope, manifest, (value) => {
      progress.value = value
    })
    if ((await readDocsManifest(scope)).digest !== manifest.digest) throw new Error('Documentation changed during download')
    try {
      await saveDocs(scope, fetched)
    } catch (error) {
      bundle.value ??= fetched.data
      throw error
    }
    bundle.value = fetched.data
    hasCompleteBundle = true
  }

  try {
    if (navigator.locks) await navigator.locks.request(`txun-developer-docs:${scope.pathname}`, update)
    else await update()
  } catch {
    updateFailed = true
  }
  const ready = await shellReady && hasCompleteBundle && !updateFailed
  progress.value = ready ? 100 : progress.value
  status.value = ready ? 'ready' : 'failed'
}

onMounted(refresh)
</script>

<template>
  <div class="developer-docs-app">
    <DocsReader
      v-if="bundle"
      :bundle="bundle"
      :locale="activeLocale"
      :location="location"
      :href="href"
      @navigate="navigate"
    >
      <template #status>
        <div class="docs-status">
          <span
            v-if="status === 'ready'"
            role="status"
          >{{ t('apps.developerDocs.ready') }}</span>
          <template v-else-if="status === 'failed'">
            <span role="status">{{ t('apps.developerDocs.failed') }}</span>
            <UButton
              size="xs"
              variant="link"
              color="neutral"
              @click="refresh"
            >
              {{ t('apps.developerDocs.retry') }}
            </UButton>
          </template>
          <span
            v-else
            role="status"
          >{{ t('apps.developerDocs.loading') }} · {{ progress }}%</span>
          <p
            v-if="notice"
            role="alert"
            class="docs-notice"
          >
            {{ t('apps.developerDocs.' + notice) }}
          </p>
        </div>
      </template>
    </DocsReader>
    <div
      v-else
      class="docs-empty"
    >
      <p
        v-if="notice"
        role="alert"
      >
        {{ t('apps.developerDocs.' + notice) }}
      </p>
      <template v-if="status === 'failed'">
        <p role="status">
          {{ t('apps.developerDocs.failed') }}
        </p>
        <UButton
          size="sm"
          @click="refresh"
        >
          {{ t('apps.developerDocs.retry') }}
        </UButton>
      </template>
      <template v-else>
        <p role="status">
          {{ t('apps.developerDocs.loading') }} · {{ progress }}%
        </p>
        <UProgress
          :model-value="progress"
          :aria-label="t('apps.developerDocs.loading')"
        />
      </template>
    </div>
  </div>
</template>

<style scoped>
.developer-docs-app {
  height: 100%;
  min-height: 0;
}
.docs-status {
  padding: 0.25rem 0.8rem;
  border-bottom: 1px solid var(--ui-border);
  color: var(--ui-text-muted);
  font-size: 0.78rem;
}
.docs-notice {
  color: var(--ui-warning);
}
.docs-empty {
  display: grid;
  min-height: 100%;
  place-content: center;
  justify-items: center;
  gap: 0.75rem;
  padding: 1rem;
}
</style>

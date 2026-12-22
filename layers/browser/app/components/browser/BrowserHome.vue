<script setup lang="ts">
import type { LocalProject } from '../../types/site'
import { useBrowserStore } from '../../stores/browser'

const emit = defineEmits<{
  navigate: [input: string]
  openLocalFile: []
  openLocalFolder: []
  openProject: [project: LocalProject]
}>()

const { t } = useI18n()
const browser = useBrowserStore()
const query = ref('')

const recentSites = computed(() => {
  const seen = new Set<string>()
  const items = []
  for (const entry of browser.history) {
    if (seen.has(entry.url)) continue
    seen.add(entry.url)
    items.push(entry)
    if (items.length >= 8) break
  }
  return items
})

const sortedProjects = computed(() =>
  browser.projects.slice().sort((a, b) => b.lastLaunchedAt - a.lastLaunchedAt)
)

function submitSearch(): void {
  const trimmed = query.value.trim()
  if (!trimmed) return
  emit('navigate', trimmed)
}
</script>

<template>
  <div class="browser-home">
    <div class="home-inner">
      <div class="home-hero">
        <div class="home-logo">
          <UIcon
            name="i-lucide-globe"
            class="size-7 text-primary"
          />
          <h1>{{ t('apps.browser.homeTitle') }}</h1>
        </div>
        <form
          class="home-search-form"
          @submit.prevent="submitSearch"
        >
          <UInput
            v-model="query"
            size="md"
            icon="i-lucide-search"
            :placeholder="t('apps.browser.homeSearchPlaceholder')"
            class="flex-1"
          />
          <UButton
            type="submit"
            size="md"
            icon="i-lucide-arrow-right"
            :aria-label="t('apps.browser.homeTitle')"
          />
        </form>
        <div class="home-local-actions">
          <UButton
            size="sm"
            variant="soft"
            color="primary"
            icon="i-lucide-file-code"
            :label="t('apps.browser.homeOpenLocalFile')"
            @click="emit('openLocalFile')"
          />
          <UButton
            size="sm"
            variant="soft"
            color="neutral"
            icon="i-lucide-folder-code"
            :label="t('apps.browser.homeOpenLocalFolder')"
            @click="emit('openLocalFolder')"
          />
        </div>
      </div>

      <!-- 登録済みローカルプロジェクト -->
      <section class="home-section">
        <div class="section-header">
          <UIcon
            name="i-lucide-folder-git-2"
            class="size-4 text-primary"
          />
          <h2>{{ t('apps.browser.homeProjects') }}</h2>
        </div>
        <div
          v-if="sortedProjects.length > 0"
          class="card-grid"
        >
          <button
            v-for="project in sortedProjects"
            :key="project.id"
            type="button"
            class="home-card"
            @click="emit('openProject', project)"
          >
            <div class="card-top">
              <UIcon
                name="i-lucide-folder-code"
                class="size-4 text-primary shrink-0"
              />
              <span class="card-title">{{ project.name }}</span>
              <UBadge
                size="xs"
                color="neutral"
                variant="subtle"
              >
                {{ project.mode.toUpperCase() }}
              </UBadge>
            </div>
            <span class="card-sub">{{ project.rootRef.mountId }}:{{ project.rootRef.path }}</span>
          </button>
        </div>
        <p
          v-else
          class="empty-note"
        >
          {{ t('apps.browser.homeNoProjects') }}
        </p>
      </section>

      <!-- ブックマーク -->
      <section class="home-section">
        <div class="section-header">
          <UIcon
            name="i-lucide-bookmark"
            class="size-4 text-warning"
          />
          <h2>{{ t('apps.browser.bookmarks') }}</h2>
        </div>
        <div
          v-if="browser.bookmarks.length > 0"
          class="card-grid"
        >
          <button
            v-for="bm in browser.bookmarks"
            :key="bm.url"
            type="button"
            class="home-card"
            @click="emit('navigate', bm.url)"
          >
            <div class="card-top">
              <UIcon
                :name="bm.kind === 'local' ? 'i-lucide-file-code' : 'i-lucide-bookmark'"
                class="size-4 text-warning shrink-0"
              />
              <span class="card-title">{{ bm.title || bm.url }}</span>
            </div>
            <span class="card-sub">{{ bm.url }}</span>
          </button>
        </div>
        <p
          v-else
          class="empty-note"
        >
          {{ t('apps.browser.noBookmarks') }}
        </p>
      </section>

      <!-- 最近閲覧したサイト -->
      <section class="home-section">
        <div class="section-header">
          <UIcon
            name="i-lucide-clock"
            class="size-4 text-muted"
          />
          <h2>{{ t('apps.browser.homeRecentSites') }}</h2>
        </div>
        <div
          v-if="recentSites.length > 0"
          class="card-grid"
        >
          <button
            v-for="item in recentSites"
            :key="item.id"
            type="button"
            class="home-card"
            @click="emit('navigate', item.url)"
          >
            <div class="card-top">
              <UIcon
                :name="item.kind === 'local' ? 'i-lucide-folder-code' : 'i-lucide-globe'"
                class="size-4 text-muted shrink-0"
              />
              <span class="card-title">{{ item.title || item.url }}</span>
            </div>
            <span class="card-sub">{{ item.url }}</span>
          </button>
        </div>
        <p
          v-else
          class="empty-note"
        >
          {{ t('apps.browser.noHistory') }}
        </p>
      </section>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.browser-home {
  height: 100%;
  overflow-y: auto;
  padding: 1.5rem 1rem;
  background: var(--ui-bg);
}

.home-inner {
  max-width: 52rem;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.home-hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.875rem;
  padding: 1rem 0 0.5rem;
}

.home-logo {
  display: flex;
  align-items: center;
  gap: 0.5rem;

  h1 {
    margin: 0;
    font-size: 1.25rem;
    font-weight: 600;
  }
}

.home-search-form {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  max-width: 34rem;
}

.home-local-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.5rem;
}

.home-section {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
}

.section-header {
  display: flex;
  align-items: center;
  gap: 0.375rem;

  h2 {
    margin: 0;
    font-size: 0.875rem;
    font-weight: 600;
  }
}

.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
  gap: 0.5rem;
}

.home-card {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 0.625rem 0.75rem;
  border-radius: 0.5rem;
  border: 1px solid var(--ui-border);
  background: var(--ui-bg-elevated);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.12s, background 0.12s;

  &:hover {
    border-color: var(--ui-primary);
    background: var(--ui-bg-accented);
  }
}

.card-top {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  min-width: 0;
}

.card-title {
  flex: 1 1 0%;
  font-size: 0.8125rem;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-sub {
  font-size: 0.7rem;
  color: var(--ui-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.empty-note {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--ui-text-muted);
}
</style>

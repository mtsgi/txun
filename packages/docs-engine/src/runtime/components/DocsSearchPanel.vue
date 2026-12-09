<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { DocsLocale, DocsSearchIndex, DocsSearchResult, DocsSectionId } from '../types'
import { searchDocs } from '../search'

const props = defineProps<{
  index: DocsSearchIndex | null
  locale: DocsLocale
  placeholder?: string
  autofocus?: boolean
}>()

const emit = defineEmits<{
  select: [payload: { pageId: string, anchor?: string }]
  close: []
}>()

const query = ref('')
const activeIndex = ref(0)

const results = computed<DocsSearchResult[]>(() => {
  if (!props.index || !query.value.trim()) return []
  return searchDocs(props.index, query.value, { limit: 18 })
})

watch(results, () => {
  activeIndex.value = 0
})

const SECTION_LABELS: Record<DocsLocale, Record<DocsSectionId, string>> = {
  ja: { guide: 'ガイド', api: 'API', cookbook: 'クックブック' },
  en: { guide: 'Guide', api: 'API', cookbook: 'Cookbook' }
}

function choose(result: DocsSearchResult): void {
  emit('select', {
    pageId: result.entry.pageId,
    anchor: result.entry.anchor || undefined
  })
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    emit('close')
    return
  }
  if (!results.value.length) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    activeIndex.value = (activeIndex.value + 1) % results.value.length
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    activeIndex.value = (activeIndex.value - 1 + results.value.length) % results.value.length
  } else if (event.key === 'Enter') {
    event.preventDefault()
    const current = results.value[activeIndex.value]
    if (current) choose(current)
  }
}
</script>

<template>
  <div
    class="flex flex-col gap-3"
    @keydown="onKeydown"
  >
    <UInput
      v-model="query"
      icon="i-lucide-search"
      size="md"
      :autofocus="autofocus"
      :placeholder="placeholder ?? (locale === 'ja' ? 'ページ・見出し・API 名を検索...' : 'Search pages, headings, APIs...')"
      :aria-label="locale === 'ja' ? 'ドキュメント全文検索' : 'Search documentation'"
    >
      <template
        v-if="query"
        #trailing
      >
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-lucide-x"
          :aria-label="locale === 'ja' ? '検索語をクリア' : 'Clear search'"
          class="justify-center"
          @click="query = ''"
        />
      </template>
    </UInput>

    <div
      v-if="!index"
      class="py-6 text-center text-sm text-muted"
    >
      {{ locale === 'ja' ? '検索インデックスを読み込み中...' : 'Loading search index...' }}
    </div>

    <div
      v-else-if="!query.trim()"
      class="py-6 text-center text-xs text-muted space-y-1"
    >
      <p>{{ locale === 'ja' ? 'キーワード・API 名・日本語で検索できます（曖昧検索対応）' : 'Search by keyword, API symbol, or Japanese text (fuzzy matching supported)' }}</p>
      <p class="font-mono opacity-80">
        {{ locale === 'ja' ? '例: useIntent / ファイルシステム / OPFS / txun://docs' : 'Examples: useIntent / FileRef / OPFS / txun://docs' }}
      </p>
    </div>

    <div
      v-else-if="results.length === 0"
      class="py-8 text-center text-sm text-muted"
    >
      {{ locale === 'ja' ? `「${query}」に一致する項目は見つかりませんでした。` : `No results found for “${query}”.` }}
    </div>

    <ul
      v-else
      role="listbox"
      class="max-h-96 space-y-1 overflow-y-auto pr-1"
    >
      <li
        v-for="(item, idx) in results"
        :key="item.entry.id"
        role="option"
        :aria-selected="idx === activeIndex"
      >
        <button
          type="button"
          :class="[
            'w-full rounded-md border p-2.5 text-left transition-colors',
            idx === activeIndex
              ? 'border-primary bg-primary/10'
              : 'border-transparent hover:border-default hover:bg-elevated'
          ]"
          @mouseenter="activeIndex = idx"
          @click="choose(item)"
        >
          <div class="flex flex-wrap items-center gap-1.5">
            <UBadge
              :color="item.entry.apiSymbol ? 'primary' : 'neutral'"
              variant="subtle"
              size="xs"
            >
              {{ item.entry.apiSymbol ? (item.entry.apiKind ?? 'API') : SECTION_LABELS[locale][item.entry.section] }}
            </UBadge>
            <span class="text-sm font-semibold text-highlighted">
              {{ item.entry.apiSymbol || item.entry.heading || item.entry.pageTitle }}
            </span>
            <span
              v-if="item.entry.heading && item.entry.heading !== item.entry.pageTitle"
              class="text-xs text-muted"
            >
              · {{ item.entry.pageTitle }}
            </span>
          </div>
          <p class="mt-1 line-clamp-2 text-xs text-muted">
            {{ item.snippet }}
          </p>
        </button>
      </li>
    </ul>
  </div>
</template>

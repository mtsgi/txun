<script setup lang="ts">
import { computed } from 'vue'
import type { DocsLocale, DocsNavSection, DocsSectionId } from '../types'

const props = defineProps<{
  sections: readonly DocsNavSection[]
  activePageId: string
  locale: DocsLocale
  resolveHref?: (pageId: string, anchor?: string) => string
}>()

const emit = defineEmits<{
  navigate: [payload: { pageId: string, anchor?: string }]
}>()

const SECTION_LABELS: Record<DocsLocale, Record<DocsSectionId, { label: string, icon: string }>> = {
  ja: {
    guide: { label: 'ガイド', icon: 'i-lucide-compass' },
    api: { label: 'API リファレンス', icon: 'i-lucide-code-2' },
    cookbook: { label: 'クックブック', icon: 'i-lucide-chef-hat' }
  },
  en: {
    guide: { label: 'Guide', icon: 'i-lucide-compass' },
    api: { label: 'API Reference', icon: 'i-lucide-code-2' },
    cookbook: { label: 'Cookbook', icon: 'i-lucide-chef-hat' }
  }
}

const labels = computed(() => SECTION_LABELS[props.locale])

function hrefFor(pageId: string): string {
  return props.resolveHref ? props.resolveHref(pageId) : `#${pageId}`
}

function handleClick(event: MouseEvent, pageId: string): void {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
    return
  }
  event.preventDefault()
  emit('navigate', { pageId })
}
</script>

<template>
  <nav
    class="space-y-5"
    :aria-label="locale === 'ja' ? 'ドキュメントナビゲーション' : 'Documentation navigation'"
  >
    <div
      v-for="section in sections"
      :key="section.id"
      class="space-y-1.5"
    >
      <div class="flex items-center gap-1.5 px-2 text-xs font-semibold uppercase tracking-wider text-muted">
        <UIcon
          :name="labels[section.id].icon"
          class="size-3.5 shrink-0"
        />
        <span>{{ labels[section.id].label }}</span>
      </div>
      <ul class="space-y-0.5">
        <li
          v-for="page in section.pages"
          :key="page.id"
        >
          <a
            :href="hrefFor(page.id)"
            :aria-current="page.id === activePageId ? 'page' : undefined"
            :class="[
              'block rounded-md px-2.5 py-1.5 text-sm transition-colors',
              page.id === activePageId
                ? 'bg-primary/12 font-semibold text-primary'
                : 'text-default hover:bg-elevated hover:text-highlighted'
            ]"
            @click="handleClick($event, page.id)"
          >
            {{ page.title }}
          </a>
        </li>
      </ul>
    </div>
  </nav>
</template>

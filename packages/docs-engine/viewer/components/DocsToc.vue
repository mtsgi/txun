<script setup lang="ts">
import type { DocsHeading, DocsLocale } from '../types'

const props = defineProps<{
  headings: readonly DocsHeading[]
  activeAnchor?: string
  locale: DocsLocale
}>()

const emit = defineEmits<{
  select: [anchor: string]
}>()

function onSelect(event: MouseEvent, id: string): void {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
    return
  }
  event.preventDefault()
  emit('select', id)
}
</script>

<template>
  <nav
    class="space-y-2"
    :aria-label="locale === 'ja' ? 'ページ内目次' : 'On this page'"
  >
    <p class="text-xs font-semibold uppercase tracking-wider text-muted">
      {{ locale === 'ja' ? 'このページの内容' : 'On this page' }}
    </p>
    <p
      v-if="headings.length === 0"
      class="text-xs text-muted"
    >
      {{ locale === 'ja' ? '見出しはありません' : 'No headings' }}
    </p>
    <ul
      v-else
      class="space-y-1 border-l border-default"
    >
      <li
        v-for="heading in headings"
        :key="heading.id"
      >
        <a
          :href="`#${encodeURIComponent(heading.id)}`"
          :class="[
            'block -ml-px border-l-2 py-1 text-xs leading-snug transition-colors',
            heading.depth >= 3 ? 'pl-5' : 'pl-3',
            props.activeAnchor === heading.id
              ? 'border-primary font-semibold text-primary'
              : 'border-transparent text-muted hover:border-accented hover:text-highlighted'
          ]"
          :aria-current="props.activeAnchor === heading.id ? 'location' : undefined"
          @click="onSelect($event, heading.id)"
        >
          {{ heading.title }}
        </a>
      </li>
    </ul>
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { DocsApiGroup, DocsLocale, DocsPage, DocsPageSummary, DocsSectionId } from '../types'
import DocsApiSection from './DocsApiSection.vue'

const props = defineProps<{
  page: DocsPage
  locale: DocsLocale
  apiGroup?: DocsApiGroup | null
  prevPage?: DocsPageSummary | null
  nextPage?: DocsPageSummary | null
  version?: string
  commit?: string
  missingAnchor?: string
  resolveHref?: (pageId: string, anchor?: string) => string
  onCopyCode?: (code: string) => Promise<void> | void
}>()

const emit = defineEmits<{
  navigate: [payload: { pageId: string, anchor?: string }]
}>()

const SECTION_TITLES: Record<DocsLocale, Record<DocsSectionId, string>> = {
  ja: {
    guide: 'ガイド',
    api: 'API リファレンス',
    cookbook: 'クックブック'
  },
  en: {
    guide: 'Guide',
    api: 'API Reference',
    cookbook: 'Cookbook'
  }
}

const sectionTitle = computed(() => props.page.category ? SECTION_TITLES[props.locale][props.page.category] : props.page.title)

function escapeAttribute(text: string): string {
  return text.replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;'
  })[char] ?? char)
}

const html = computed(() => props.page.html
  .replace(/@@TXUN_DOCS_LINK:([a-z0-9/-]+)(?:#([a-z0-9-]+))?@@/g,
    (_, pageId: string, anchor?: string) => escapeAttribute(hrefFor(pageId, anchor)))
  .replaceAll('@@TXUN_DOCS_COPY@@', props.locale === 'ja' ? 'コピー' : 'Copy'))

function hrefFor(pageId: string, anchor?: string): string {
  return props.resolveHref ? props.resolveHref(pageId, anchor) : `#${pageId}${anchor ? `#${anchor}` : ''}`
}

async function handleContentClick(event: MouseEvent): Promise<void> {
  if (!(event.target instanceof Element)) return
  const copyButton = event.target.closest<HTMLButtonElement>('button[data-docs-copy]')
  if (copyButton) {
    const code = props.page.code[Number(copyButton.dataset.docsCopy)]
    if (code === undefined) return
    const label = copyButton.querySelector('[data-copy-label]') ?? copyButton
    try {
      if (props.onCopyCode) await props.onCopyCode(code)
      else await navigator.clipboard.writeText(code)
      copyButton.setAttribute('data-copied', 'true')
      label.textContent = props.locale === 'ja' ? 'コピー済み' : 'Copied'
      setTimeout(() => {
        copyButton.removeAttribute('data-copied')
        label.textContent = props.locale === 'ja' ? 'コピー' : 'Copy'
      }, 1800)
    } catch {
      label.textContent = props.locale === 'ja' ? 'コピー失敗' : 'Copy failed'
    }
    return
  }

  const target = event.target.closest<HTMLAnchorElement>('a[data-docs-location]')
  if (!target?.dataset.docsLocation || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
  const [pageId, anchor] = target.dataset.docsLocation.split('#')
  if (!pageId) return
  event.preventDefault()
  emit('navigate', { pageId, anchor })
}

function handleSiblingClick(event: MouseEvent, pageId: string): void {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
    return
  }
  event.preventDefault()
  emit('navigate', { pageId })
}
</script>

<template>
  <div class="min-w-0">
    <!-- パンくず -->
    <nav
      class="mb-4 flex flex-wrap items-center gap-1.5 text-xs text-muted"
      :aria-label="locale === 'ja' ? 'パンくずリスト' : 'Breadcrumb'"
    >
      <span>{{ sectionTitle }}</span>
      <UIcon
        name="i-lucide-chevron-right"
        class="size-3.5 shrink-0"
      />
      <span class="font-medium text-highlighted">{{ page.title }}</span>
    </nav>

    <!-- 指定アンカー未検出の安全な通知 -->
    <UAlert
      v-if="missingAnchor"
      color="warning"
      variant="soft"
      icon="i-lucide-alert-circle"
      class="mb-5"
      :title="locale === 'ja' ? '指定された見出しが見つかりませんでした' : 'Requested section was not found'"
      :description="locale === 'ja'
        ? `アンカー「#${missingAnchor}」はこのページに存在しないため、先頭を表示しています。`
        : `Anchor “#${missingAnchor}” does not exist on this page. Showing the top of the page instead.`"
    />

    <!-- ページ見出し・概要 -->
    <header class="mb-6 space-y-2 border-b border-default pb-5">
      <h1 class="text-2xl sm:text-3xl font-bold tracking-tight text-highlighted">
        {{ page.title }}
      </h1>
      <p
        v-if="page.description"
        class="text-sm sm:text-base text-muted leading-relaxed"
      >
        {{ page.description }}
      </p>
    </header>

    <!-- 本文 HTML（Markdown 変換・コードハイライト済み） -->
    <div
      class="txun-docs-prose"
      @click="handleContentClick"
    >
      <!-- eslint-disable-next-line vue/no-v-html -->
      <div v-html="html" />
    </div>

    <!-- 自動生成 API リファレンスセクション -->
    <DocsApiSection
      v-if="apiGroup"
      :group="apiGroup"
      :commit="commit"
      :locale="locale"
      :on-copy-code="onCopyCode"
    />

    <!-- 前後ページナビゲーション -->
    <nav
      v-if="prevPage || nextPage"
      class="mt-10 grid grid-cols-1 gap-3 border-t border-default pt-6 sm:grid-cols-2"
      :aria-label="locale === 'ja' ? '前後のページ' : 'Previous and next pages'"
    >
      <a
        v-if="prevPage"
        :href="hrefFor(prevPage.id)"
        class="group flex flex-col gap-1 rounded-lg border border-default p-3.5 transition-colors hover:border-primary"
        @click="handleSiblingClick($event, prevPage.id)"
      >
        <span class="flex items-center gap-1 text-xs text-muted">
          <UIcon
            name="i-lucide-arrow-left"
            class="size-3.5"
          />
          {{ locale === 'ja' ? '前のページ' : 'Previous' }}
        </span>
        <span class="text-sm font-semibold text-highlighted group-hover:text-primary">
          {{ prevPage.title }}
        </span>
      </a>
      <div v-else />

      <a
        v-if="nextPage"
        :href="hrefFor(nextPage.id)"
        class="group flex flex-col items-end gap-1 rounded-lg border border-default p-3.5 text-right transition-colors hover:border-primary"
        @click="handleSiblingClick($event, nextPage.id)"
      >
        <span class="flex items-center gap-1 text-xs text-muted">
          {{ locale === 'ja' ? '次のページ' : 'Next' }}
          <UIcon
            name="i-lucide-arrow-right"
            class="size-3.5"
          />
        </span>
        <span class="text-sm font-semibold text-highlighted group-hover:text-primary">
          {{ nextPage.title }}
        </span>
      </a>
    </nav>

    <!-- 生成元バージョン・コミットフッター -->
    <footer class="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-default pt-4 text-xs text-muted">
      <span class="font-mono">{{ `docs/${locale}/${page.id}.md` }}</span>
      <span
        v-if="version || commit"
        class="font-mono"
      >
        TxunOS v{{ version ?? '0.1.0' }}<template v-if="commit"> · {{ commit }}</template>
      </span>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { DocsApiGroup, DocsLocale, DocsPage, DocsPageSummary, DocsSectionId } from '../types'
import { isInternalTxunUrl, parseDocsUrl } from '../url'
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
  externalLink: [url: string]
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

const sectionTitle = computed(() => SECTION_TITLES[props.locale][props.page.section])
const codeBlockMap = computed(() => new Map(props.page.codeBlocks.map(block => [block.id, block])))

function hrefFor(pageId: string, anchor?: string): string {
  return props.resolveHref ? props.resolveHref(pageId, anchor) : `#${pageId}${anchor ? `#${anchor}` : ''}`
}

async function handleContentClick(event: MouseEvent): Promise<void> {
  const target = event.target as HTMLElement | null
  if (!target) return

  // 1. コードコピーボタンのクリック
  const copyButton = target.closest<HTMLButtonElement>('button[data-code-copy]')
  if (copyButton) {
    event.preventDefault()
    const blockId = copyButton.getAttribute('data-code-copy')
    const block = blockId ? codeBlockMap.value.get(blockId) : undefined
    if (!block) return
    try {
      if (props.onCopyCode) {
        await props.onCopyCode(block.code)
      } else if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(block.code)
      }
      copyButton.setAttribute('data-copied', 'true')
      const label = copyButton.querySelector('[data-copy-label]')
      if (label) {
        label.textContent = props.locale === 'ja' ? 'コピー済み' : 'Copied'
      }
      setTimeout(() => {
        copyButton.removeAttribute('data-copied')
        if (label) {
          label.textContent = props.locale === 'ja' ? 'コピー' : 'Copy'
        }
      }, 1800)
    } catch {
      // ignore clipboard errors
    }
    return
  }

  // 2. 内部ドキュメントリンク・見出しアンカーリンクのクリック
  const anchorEl = target.closest<HTMLAnchorElement>('a')
  if (!anchorEl) return

  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
    return
  }

  const docPage = anchorEl.getAttribute('data-doc-page')
  const docAnchor = anchorEl.getAttribute('data-doc-anchor') ?? ''
  if (docPage) {
    event.preventDefault()
    emit('navigate', { pageId: docPage, anchor: docAnchor || undefined })
    return
  }

  const rawHref = anchorEl.getAttribute('href') ?? ''
  if (rawHref.startsWith('#')) {
    event.preventDefault()
    const id = decodeURIComponent(rawHref.slice(1))
    emit('navigate', { pageId: props.page.id, anchor: id || undefined })
    return
  }

  if (isInternalTxunUrl(rawHref)) {
    event.preventDefault()
    const parsed = parseDocsUrl(rawHref)
    if (parsed) {
      emit('navigate', { pageId: parsed.pageId || 'guide/getting-started', anchor: parsed.anchor || undefined })
    }
    return
  }

  if (/^https?:\/\//i.test(rawHref)) {
    emit('externalLink', rawHref)
  }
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

    <!-- 本文 HTML（Markdown 変換 + Shiki コードハイライト済み） -->
    <div
      class="txun-docs-prose"
      @click="handleContentClick"
    >
      <!-- eslint-disable-next-line vue/no-v-html -->
      <div v-html="page.html" />
    </div>

    <!-- 自動生成 API リファレンスセクション -->
    <DocsApiSection
      v-if="apiGroup"
      :group="apiGroup"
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
      <span class="font-mono">{{ page.sourcePath }}</span>
      <span
        v-if="version || commit"
        class="font-mono"
      >
        TxunOS v{{ version ?? '0.1.0' }}<template v-if="commit"> · {{ commit }}</template>
      </span>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { UButton, UInput } from '#components'
import { loadDocsSearch } from './search'
import type { DocsBundle, DocsLocale, DocsLocation } from './types'

const props = defineProps<{
  bundle: DocsBundle
  locale: DocsLocale
  location: DocsLocation
  href: (location: DocsLocation) => string
}>()

const emit = defineEmits<{ navigate: [location: DocsLocation] }>()
const wording = {
  ja: {
    title: '開発者ドキュメント', navigation: 'ページ一覧', toc: 'このページ', search: 'ドキュメントを検索',
    none: '一致する項目がありません', copy: 'コピー', copied: 'コピーしました', copyFailed: 'コピーできませんでした',
    breadcrumbs: 'パンくずリスト', overview: 'トップ', version: '生成元',
    guide: 'ガイド', api: 'API リファレンス', cookbook: 'クックブック'
  },
  en: {
    title: 'Developer Docs', navigation: 'Pages', toc: 'On this page', search: 'Search docs',
    none: 'No matching sections', copy: 'Copy', copied: 'Copied', copyFailed: 'Could not copy',
    breadcrumbs: 'Breadcrumbs', overview: 'Home', version: 'Source',
    guide: 'Guide', api: 'API reference', cookbook: 'Cookbook'
  }
}

const labels = computed(() => wording[props.locale])
const edition = computed(() => props.bundle.editions[props.locale])
const page = computed(() => edition.value.pages.find(item => item.id === props.location.pageId))
const groups = computed(() => (['guide', 'api', 'cookbook'] as const).map(category => ({
  label: labels.value[category],
  pages: edition.value.pages.filter(item => item.category === category)
})))
const query = ref('')
const search = computed(() => loadDocsSearch(edition.value.search))
const matches = computed(() => query.value.trim() ? search.value(query.value) : [])
const panel = ref<HTMLElement>()
const article = ref<HTMLElement>()
const compact = ref<'navigation' | 'toc'>()
const copyStatus = ref('')

function docsHref(pageId: string, anchor?: string): string {
  return props.href({ pageId, anchor })
}

function attr(text: string): string {
  return text.replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;'
  })[char] ?? char)
}

const body = computed(() => (page.value?.html ?? '')
  .replace(/@@TXUN_DOCS_LINK:([a-z0-9/-]+)(?:#([a-z0-9-]+))?@@/g,
    (_, pageId: string, anchor?: string) => attr(docsHref(pageId, anchor)))
  .replaceAll('@@TXUN_DOCS_COPY@@', labels.value.copy))

async function scrollToLocation(focus = false): Promise<void> {
  await nextTick()
  const container = panel.value
  if (!container) return
  const anchor = props.location.anchor
  const target = anchor
    ? Array.from(article.value?.querySelectorAll<HTMLElement>('[id]') ?? []).find(element => element.id === anchor)
    : undefined
  container.scrollTop = target
    ? container.scrollTop + target.getBoundingClientRect().top - container.getBoundingClientRect().top - 12
    : 0
  if (focus) {
    const heading = target ?? article.value?.querySelector<HTMLElement>('h1')
    heading?.setAttribute('tabindex', '-1')
    heading?.focus({ preventScroll: true })
  }
}

watch(() => [props.location.pageId, props.location.anchor, page.value], () => scrollToLocation(), { flush: 'post', immediate: true })

function navigate(event: MouseEvent, location: DocsLocation): void {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  compact.value = undefined
  query.value = ''
  emit('navigate', location)
  void scrollToLocation(true)
}

async function onBodyClick(event: MouseEvent): Promise<void> {
  if (!(event.target instanceof Element)) return
  const link = event.target.closest<HTMLElement>('[data-docs-location]')
  if (link?.dataset.docsLocation) {
    const [pageId, anchor] = link.dataset.docsLocation.split('#')
    if (pageId) navigate(event, { pageId, anchor })
    return
  }
  const button = event.target.closest<HTMLButtonElement>('button[data-docs-copy]')
  if (!button) return
  const code = page.value?.code[Number(button.dataset.docsCopy)]
  if (code === undefined) return
  try {
    await navigator.clipboard.writeText(code)
    copyStatus.value = labels.value.copied
    button.textContent = labels.value.copied
  } catch {
    copyStatus.value = labels.value.copyFailed
    button.textContent = labels.value.copyFailed
  }
}
</script>

<template>
  <section
    class="docs-reader"
    :lang="locale"
  >
    <header class="docs-toolbar">
      <a
        class="docs-brand"
        :href="docsHref('index')"
        @click="navigate($event, { pageId: 'index' })"
      >{{ labels.title }}</a>
      <div
        class="docs-search"
        @keydown.esc="query = ''"
      >
        <UInput
          v-model="query"
          type="search"
          :placeholder="labels.search"
          :aria-label="labels.search"
          class="docs-search-input"
        />
        <ul
          v-if="query.trim()"
          class="docs-results"
          :aria-label="labels.search"
        >
          <li
            v-for="result in matches"
            :key="result.pageId + '#' + result.anchor"
          >
            <a
              :href="docsHref(result.pageId, result.anchor)"
              @click="navigate($event, result)"
            >
              <strong>{{ result.heading || result.title }}</strong>
              <small v-if="result.heading">{{ result.title }}</small>
            </a>
          </li>
          <li
            v-if="!matches.length"
            class="docs-result-empty"
            role="status"
          >
            {{ labels.none }}
          </li>
        </ul>
      </div>
      <slot name="controls" />
      <div class="docs-compact-controls">
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          :aria-expanded="compact === 'navigation'"
          @click="compact = compact === 'navigation' ? undefined : 'navigation'"
        >
          {{ labels.navigation }}
        </UButton>
        <UButton
          v-if="page?.headings.length"
          size="sm"
          color="neutral"
          variant="outline"
          :aria-expanded="compact === 'toc'"
          @click="compact = compact === 'toc' ? undefined : 'toc'"
        >
          {{ labels.toc }}
        </UButton>
      </div>
    </header>
    <slot name="status" />
    <div
      ref="panel"
      class="docs-scroll"
    >
      <div class="docs-columns">
        <nav
          :class="['docs-navigation', { 'docs-panel-open': compact === 'navigation' }]"
          :aria-label="labels.navigation"
        >
          <section
            v-for="group in groups"
            :key="group.label"
          >
            <h2>{{ group.label }}</h2>
            <ul>
              <li
                v-for="entry in group.pages"
                :key="entry.id"
              >
                <a
                  :href="docsHref(entry.id)"
                  :aria-current="page?.id === entry.id ? 'page' : undefined"
                  @click="navigate($event, { pageId: entry.id })"
                >{{ entry.title }}</a>
              </li>
            </ul>
          </section>
        </nav>
        <article
          v-if="page"
          ref="article"
          class="docs-article"
        >
          <nav
            v-if="page.category"
            class="docs-crumbs"
            :aria-label="labels.breadcrumbs"
          >
            <a
              :href="docsHref('index')"
              @click="navigate($event, { pageId: 'index' })"
            >{{ labels.overview }}</a>
            <span aria-hidden="true">/</span><span>{{ labels[page.category] }}</span>
            <span aria-hidden="true">/</span><span aria-current="page">{{ page.title }}</span>
          </nav>
          <h1>{{ page.title }}</h1>
          <p class="docs-description">
            {{ page.description }}
          </p>
          <!-- The shared generator escapes HTML and validates links before producing this body. -->
          <!-- eslint-disable vue/no-v-html -->
          <div
            class="docs-prose"
            @click="onBodyClick"
            v-html="body"
          />
          <!-- eslint-enable vue/no-v-html -->
          <footer class="docs-source">
            {{ labels.version }} · TxunOS {{ bundle.version }} ·
            <a :href="'https://github.com/mtsgi/txun/commit/' + bundle.commit"><code>{{ bundle.commit.slice(0, 12) }}</code></a>
          </footer>
        </article>
        <nav
          v-if="page?.headings.length"
          :class="['docs-toc', { 'docs-panel-open': compact === 'toc' }]"
          :aria-label="labels.toc"
        >
          <h2>{{ labels.toc }}</h2>
          <ul>
            <li
              v-for="heading in page.headings"
              :key="heading.id"
              :data-depth="heading.depth"
            >
              <a
                :href="docsHref(page.id, heading.id)"
                :aria-current="heading.id === location.anchor ? 'location' : undefined"
                @click="navigate($event, { pageId: page.id, anchor: heading.id })"
              >{{ heading.title }}</a>
            </li>
          </ul>
        </nav>
      </div>
    </div>
    <span
      class="sr-only"
      role="status"
    >{{ copyStatus }}</span>
  </section>
</template>

<style scoped>
.docs-reader {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  color: var(--ui-text);
  background: var(--ui-bg);
  font-family: system-ui, sans-serif;
}
.docs-toolbar {
  position: relative;
  z-index: 3;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  padding: 0.75rem clamp(0.75rem, 2.5cqw, 2rem);
  border-bottom: 1px solid var(--ui-border);
}
.docs-brand {
  color: var(--ui-text-highlighted);
  font-weight: 700;
  letter-spacing: -0.025em;
}
.docs-search {
  position: relative;
  flex: 1 1 12rem;
  max-width: 24rem;
}
.docs-search-input {
  width: 100%;
}
.docs-results {
  position: absolute;
  top: calc(100% + 0.35rem);
  width: 100%;
  max-height: min(20rem, 50vh);
  overflow: auto;
  border: 1px solid var(--ui-border);
  border-radius: 0.5rem;
  background: var(--ui-bg);
  box-shadow: 0 8px 24px rgb(0 0 0 / 12%);
}
.docs-results a,
.docs-result-empty {
  display: block;
  padding: 0.55rem 0.75rem;
}
.docs-results a:hover,
.docs-results a:focus-visible,
.docs-navigation a:hover,
.docs-toc a:hover {
  background: var(--ui-bg-elevated);
}
.docs-results small {
  display: block;
  color: var(--ui-text-muted);
}
.docs-compact-controls {
  display: none;
  gap: 0.5rem;
}
.docs-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
}
.docs-columns {
  display: grid;
  grid-template-columns: clamp(10rem, 20cqw, 15rem) minmax(0, 1fr) clamp(8rem, 16cqw, 13rem);
  gap: clamp(0.75rem, 2.5cqw, 2rem);
  max-width: 96rem;
  min-height: 100%;
  margin-inline: auto;
  padding-inline: clamp(0.75rem, 2.5cqw, 2rem);
}
.docs-navigation,
.docs-toc {
  position: sticky;
  top: 0;
  align-self: start;
  max-height: 100%;
  padding: 1.5rem 0;
  font-size: 0.875rem;
}
.docs-navigation {
  border-inline-end: 1px solid var(--ui-border);
  padding-inline-end: 0.5rem;
}
.docs-navigation section + section {
  margin-top: 1rem;
}
.docs-navigation h2,
.docs-toc h2 {
  margin: 0 0 0.3rem;
  color: var(--ui-text-highlighted);
  font-size: 0.875rem;
  font-weight: 700;
}
.docs-navigation a,
.docs-toc a {
  display: block;
  padding: 0.3rem 0.4rem;
  border-radius: 0.3rem;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.docs-navigation a[aria-current],
.docs-toc a[aria-current] {
  color: var(--ui-primary);
  font-weight: 650;
}
.docs-toc [data-depth="3"] {
  margin-inline-start: 0.5rem;
}
.docs-article {
  min-width: 0;
  padding-block: 1.5rem 2.5rem;
}
.docs-crumbs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  margin-bottom: 0.8rem;
  color: var(--ui-text-muted);
  font-size: 0.8rem;
}
.docs-article h1 {
  color: var(--ui-text-highlighted);
  font-size: clamp(1.65rem, 4cqw, 2.75rem);
  font-weight: 750;
  letter-spacing: -0.035em;
  line-height: 1.17;
}
.docs-description {
  margin: 0.8rem 0 1.75rem;
  color: var(--ui-text-muted);
  line-height: 1.6;
}
.docs-prose {
  overflow-wrap: anywhere;
  line-height: 1.7;
}
.docs-prose :deep(h2),
.docs-prose :deep(h3) {
  color: var(--ui-text-highlighted);
  font-size: 1.2rem;
  font-weight: 700;
  margin: 1.6rem 0 0.5rem;
  scroll-margin-top: 0.75rem;
}
.docs-prose :deep(p),
.docs-prose :deep(ul),
.docs-prose :deep(ol) {
  margin: 0.5rem 0 1rem;
}
.docs-prose :deep(ul),
.docs-prose :deep(ol) {
  padding-inline-start: 1.4rem;
  list-style: revert;
}
.docs-prose :deep(a),
.docs-crumbs a,
.docs-source a {
  color: var(--ui-primary);
  text-underline-offset: 0.17em;
  text-decoration: underline;
}
.docs-prose :deep(:not(pre) > code) {
  padding: 0.1rem 0.28rem;
  background: var(--ui-bg-elevated);
  border-radius: 0.2rem;
  font-size: 0.86em;
}
.docs-prose :deep(.docs-code) {
  overflow: hidden;
  margin: 1rem 0 1.25rem;
  border: 1px solid var(--ui-border);
  border-radius: 0.5rem;
  background: var(--ui-bg-muted);
}
.docs-prose :deep(figcaption) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.3rem 0.7rem;
  border-bottom: 1px solid var(--ui-border);
  color: var(--ui-text-muted);
  font-family: ui-monospace, monospace;
  font-size: 0.75rem;
}
.docs-prose :deep(figcaption button) {
  flex-shrink: 0;
  padding: 0.18rem 0.45rem;
  border: 1px solid var(--ui-border);
  border-radius: 0.25rem;
  cursor: pointer;
  color: var(--ui-text-highlighted);
}
.docs-prose :deep(pre) {
  overflow: auto;
  padding: 0.75rem;
  font-size: 0.83rem;
  line-height: 1.55;
}
.docs-prose :deep(.hljs-keyword),
.docs-prose :deep(.hljs-selector-tag) {
  color: light-dark(#8021a7, #e1a7f7);
}
.docs-prose :deep(.hljs-string),
.docs-prose :deep(.hljs-attr) {
  color: light-dark(#0b6b41, #70dda7);
}
.docs-prose :deep(.hljs-comment) {
  color: var(--ui-text-muted);
}
.docs-prose :deep(.hljs-title),
.docs-prose :deep(.hljs-number),
.docs-prose :deep(.hljs-literal) {
  color: light-dark(#1b5a9e, #9bcaff);
}
.docs-source {
  margin-top: 2rem;
  padding-top: 1rem;
  border-top: 1px solid var(--ui-border);
  color: var(--ui-text-muted);
  font-size: 0.85rem;
}
@container (max-width: 56rem) {
  .docs-compact-controls {
    display: flex;
  }
  .docs-columns {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
  }
  .docs-navigation,
  .docs-toc {
    display: none;
    position: static;
    padding: 0.75rem 0;
    border: 0;
    border-bottom: 1px solid var(--ui-border);
  }
  .docs-panel-open {
    display: block;
    grid-row: 1;
  }
}
</style>

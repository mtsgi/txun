<script setup lang="ts">
import { ref } from 'vue'
import type { DocsApiGroup, DocsApiSymbolKind, DocsLocale } from '../types'

const props = defineProps<{
  group: DocsApiGroup
  locale: DocsLocale
  onCopyCode?: (code: string) => Promise<void> | void
}>()

const copiedAnchor = ref<string | null>(null)

const KIND_COLORS: Record<DocsApiSymbolKind, 'primary' | 'secondary' | 'success' | 'info' | 'warning' | 'neutral'> = {
  composable: 'primary',
  store: 'secondary',
  function: 'info',
  interface: 'success',
  type: 'neutral',
  class: 'warning',
  constant: 'neutral',
  component: 'primary'
}

const KIND_LABELS: Record<DocsApiSymbolKind, string> = {
  composable: 'Composable',
  store: 'Store',
  function: 'Function',
  interface: 'Interface',
  type: 'Type',
  class: 'Class',
  constant: 'Constant',
  component: 'Component'
}

async function copySignature(anchor: string, signature: string): Promise<void> {
  try {
    if (props.onCopyCode) {
      await props.onCopyCode(signature)
    } else if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(signature)
    }
    copiedAnchor.value = anchor
    setTimeout(() => {
      if (copiedAnchor.value === anchor) copiedAnchor.value = null
    }, 1800)
  } catch {
    // ignore clipboard failure
  }
}
</script>

<template>
  <section
    class="mt-10 space-y-6 border-t border-default pt-8"
    :aria-label="locale === 'ja' ? '自動生成 API リファレンス' : 'Auto-generated API Reference'"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2
        id="api-symbols"
        class="text-xl font-bold text-highlighted scroll-mt-18"
      >
        {{ locale === 'ja' ? '公開 API シンボル一覧' : 'Public API Symbols' }}
      </h2>
      <UBadge
        color="neutral"
        variant="subtle"
        size="sm"
      >
        {{ locale === 'ja' ? `TypeScript / TSDoc 自動生成（${group.symbols.length} 件）` : `Auto-generated from TypeScript / TSDoc (${group.symbols.length})` }}
      </UBadge>
    </div>

    <article
      v-for="symbol in group.symbols"
      :key="symbol.anchor"
      class="rounded-lg border border-default bg-elevated/40 p-4 sm:p-5 space-y-4"
    >
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <h3
            :id="symbol.anchor"
            class="font-mono text-base font-bold text-highlighted scroll-mt-18 break-all"
          >
            {{ symbol.name }}
          </h3>
          <UBadge
            :color="KIND_COLORS[symbol.kind]"
            variant="soft"
            size="sm"
          >
            {{ KIND_LABELS[symbol.kind] }}
          </UBadge>
        </div>
        <span class="font-mono text-xs text-muted break-all">
          {{ symbol.source.file }}#L{{ symbol.source.line }}
        </span>
      </div>

      <p class="text-sm leading-relaxed text-default">
        {{ symbol.summary[locale] || symbol.summary.en || symbol.summary.ja }}
      </p>

      <div class="txun-docs-api-sig rounded-md border border-default bg-default overflow-hidden">
        <div class="flex items-center justify-between border-b border-default bg-muted/40 px-3 py-1.5 text-xs text-muted">
          <span class="font-mono uppercase">TS</span>
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            :icon="copiedAnchor === symbol.anchor ? 'i-lucide-check' : 'i-lucide-copy'"
            :label="copiedAnchor === symbol.anchor ? (locale === 'ja' ? 'コピー済み' : 'Copied') : (locale === 'ja' ? 'コピー' : 'Copy')"
            @click="copySignature(symbol.anchor, symbol.signature)"
          />
        </div>
        <!-- eslint-disable-next-line vue/no-v-html -->
        <div v-html="symbol.signatureHtml" />
      </div>

      <div
        v-if="symbol.params.length > 0"
        class="space-y-2"
      >
        <h4 class="text-xs font-semibold uppercase tracking-wider text-muted">
          {{ locale === 'ja' ? 'パラメータ' : 'Parameters' }}
        </h4>
        <div class="overflow-x-auto rounded-md border border-default">
          <table class="w-full text-left text-xs border-collapse">
            <thead class="bg-muted/50 text-highlighted">
              <tr>
                <th class="px-3 py-2 font-semibold border-b border-default">
                  {{ locale === 'ja' ? '名前' : 'Name' }}
                </th>
                <th class="px-3 py-2 font-semibold border-b border-default">
                  {{ locale === 'ja' ? '型' : 'Type' }}
                </th>
                <th class="px-3 py-2 font-semibold border-b border-default">
                  {{ locale === 'ja' ? '説明' : 'Description' }}
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-default">
              <tr
                v-for="param in symbol.params"
                :key="param.name"
              >
                <td class="px-3 py-2 font-mono font-semibold text-highlighted whitespace-nowrap">
                  {{ param.name }}<span
                    v-if="param.optional"
                    class="text-muted"
                  >?</span>
                </td>
                <td class="px-3 py-2 font-mono text-primary break-all">
                  {{ param.type }}<span
                    v-if="param.defaultValue"
                    class="text-muted"
                  > = {{ param.defaultValue }}</span>
                </td>
                <td class="px-3 py-2 text-default">
                  {{ param.description[locale] || param.description.en || param.description.ja || '—' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div
        v-if="symbol.returnType"
        class="space-y-1"
      >
        <h4 class="text-xs font-semibold uppercase tracking-wider text-muted">
          {{ locale === 'ja' ? '戻り値' : 'Returns' }}
        </h4>
        <div class="flex flex-wrap items-baseline gap-2 text-xs">
          <code class="rounded border border-default bg-default px-2 py-0.5 font-mono text-primary break-all">{{ symbol.returnType }}</code>
          <span
            v-if="symbol.returns?.[locale]"
            class="text-default"
          >{{ symbol.returns[locale] }}</span>
        </div>
      </div>

      <div
        v-if="symbol.members.length > 0"
        class="space-y-2"
      >
        <h4 class="text-xs font-semibold uppercase tracking-wider text-muted">
          {{
            symbol.kind === 'component'
              ? (locale === 'ja' ? 'Props / Emits / Expose' : 'Props / Emits / Expose')
              : symbol.kind === 'store' || symbol.kind === 'composable'
                ? (locale === 'ja' ? '公開メンバー・メソッド' : 'Exposed Members & Methods')
                : (locale === 'ja' ? 'プロパティ・メンバー' : 'Properties & Members')
          }}
        </h4>
        <div class="overflow-x-auto rounded-md border border-default">
          <table class="w-full text-left text-xs border-collapse">
            <thead class="bg-muted/50 text-highlighted">
              <tr>
                <th class="px-3 py-2 font-semibold border-b border-default">
                  {{ locale === 'ja' ? 'メンバー' : 'Member' }}
                </th>
                <th class="px-3 py-2 font-semibold border-b border-default">
                  {{ locale === 'ja' ? '型' : 'Type' }}
                </th>
                <th class="px-3 py-2 font-semibold border-b border-default">
                  {{ locale === 'ja' ? '説明' : 'Description' }}
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-default">
              <tr
                v-for="member in symbol.members"
                :key="`${member.kind}-${member.name}`"
              >
                <td class="px-3 py-2 font-mono font-semibold text-highlighted whitespace-nowrap">
                  <UBadge
                    v-if="member.kind === 'emit' || member.kind === 'expose'"
                    color="neutral"
                    variant="subtle"
                    size="xs"
                    class="mr-1.5"
                  >
                    {{ member.kind }}
                  </UBadge>
                  {{ member.name }}<span
                    v-if="member.optional"
                    class="text-muted"
                  >?</span>
                </td>
                <td class="px-3 py-2 font-mono text-primary break-all">
                  {{ member.type }}
                </td>
                <td class="px-3 py-2 text-default">
                  {{ member.description[locale] || member.description.en || member.description.ja || '—' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </article>
  </section>
</template>

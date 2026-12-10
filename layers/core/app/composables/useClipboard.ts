import { computed } from 'vue'
import { useClipboardStore } from '../stores/clipboard'
import type { ClipboardEntry } from '../stores/clipboard'
import { useWindowDialog } from './useWindowDialog'
import type { WindowConfirmOptions } from './useWindowDialog'

import { useDesktopStore } from '../stores/desktop'
import { useWindowDialogStore } from '../stores/window-dialog'

function isEditable(target: HTMLElement): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
    || target.isContentEditable || target.hasAttribute('data-txun-editable')
}

function isAvailable(target: HTMLElement): boolean {
  if (!target.isConnected || target.closest('[inert], [hidden], :disabled')) return false
  const view = target.ownerDocument.defaultView
  if (!view || view.getComputedStyle(target).visibility === 'hidden') return false
  for (let ancestor: HTMLElement | null = target; ancestor; ancestor = ancestor.parentElement) {
    if (view.getComputedStyle(ancestor).display === 'none') return false
  }
  return true
}

/**
 * 現在アクティブな入力要素へテキストを挿入するユーティリティ関数
 */
export function insertTextToActiveElement(text: string, targetEl?: HTMLElement | null): boolean {
  if (typeof document === 'undefined') return false

  const target = targetEl || (document.activeElement as HTMLElement | null)
  if (!target || !isAvailable(target)) return false

  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    if (target.readOnly) return false
    // input / textarea 要素
    const start = target.selectionStart ?? target.value.length
    const end = target.selectionEnd ?? target.value.length
    const val = target.value
    const nextVal = val.substring(0, start) + text + val.substring(end)
    target.value = nextVal
    const nextCursor = start + text.length
    if (target.selectionStart !== null) target.setSelectionRange(nextCursor, nextCursor)

    // Vueのv-model等のリアクティビティを同期させるためのInput/Changeイベント発行
    target.dispatchEvent(new Event('input', { bubbles: true }))
    target.dispatchEvent(new Event('change', { bubbles: true }))
    target.focus()
    return true
  }

  if (target.isContentEditable) {
    // contenteditable 要素
    target.focus()
    const selection = target.ownerDocument.getSelection()
    if (selection) {
      const document = target.ownerDocument
      const range = selection.rangeCount ? selection.getRangeAt(0) : document.createRange()
      if (!selection.rangeCount || !target.contains(range.commonAncestorContainer)) {
        range.selectNodeContents(target)
        range.collapse(false)
      }
      range.deleteContents()
      const textNode = document.createTextNode(text)
      range.insertNode(textNode)
      range.setStartAfter(textNode)
      range.collapse(true)
      selection.removeAllRanges()
      selection.addRange(range)
      target.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    }
  }

  return false
}

export function useClipboard() {
  const store = useClipboardStore()
  const dialogs = useWindowDialog()
  const requests = useWindowDialogStore()
  const desktop = useDesktopStore()

  function canPaste(target: HTMLElement, implicit: boolean): boolean {
    if (!isAvailable(target)) return false
    const desktopDialog = target.closest('[data-txun-desktop-dialog]')
    if (requests.active) return desktopDialog?.getAttribute('data-txun-desktop-dialog') === String(requests.active.id)
    if (desktopDialog) return false
    const owner = target.closest<HTMLElement>('[data-txun-window-id]')?.dataset.txunWindowId
    const front = desktop.topWindow?.id
    if (!owner) return !implicit || !front || !requests.activeFor(front)
    if (!desktop.visibleWindows.some(window => window.id === owner) || (implicit && owner !== front)) return false
    const active = requests.activeFor(owner)
    const surface = target.closest('[data-dialog-id]')
    return active ? surface?.getAttribute('data-dialog-id') === String(active.id) : !surface
  }

  /** 確認を開始した時点の未ピン留め項目をまとめて削除する。 */
  async function confirmClearHistory(options: WindowConfirmOptions): Promise<boolean> {
    const targets = new Set(store.history.filter(item => !item.pinned))
    if (!targets.size || !await dialogs.confirm({ ...options, destructive: true })) return false
    store.clearHistory(true, targets)
    return true
  }

  /**
   * エントリを現在のアクティブ要素（または直前の入力要素、指定要素）に貼り付ける
   */
  function pasteEntry(entry: ClipboardEntry, targetEl?: HTMLElement | null): boolean {
    if (!entry || typeof document === 'undefined') return false

    const active = document.activeElement
    const previous = store.lastEditableTarget
    const current = active instanceof HTMLElement && isEditable(active)
      && !active.closest('.clipboard-history-panel, .editable-context-menu-container')
      ? active
      : undefined
    const target = targetEl
      ?? [current, previous?.element].find(el => el && canPaste(el, true))
    if (targetEl && !canPaste(targetEl, false)) return false

    const front = desktop.topWindow?.id
    const modalOpen = !!requests.active || (front !== undefined && !!requests.activeFor(front))
    if (!target && modalOpen) return false

    const type = entry.type === 'html' ? 'text' : entry.type
    let success = true
    if (type === 'text') {
      if (target && target !== current && target === previous?.element
        && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
        && target.selectionStart !== null && previous.selectionStart !== undefined && previous.selectionEnd !== undefined) {
        target.setSelectionRange(previous.selectionStart, previous.selectionEnd)
      }
      if (target) success = insertTextToActiveElement(entry.content, target)
      navigator.clipboard?.writeText?.(entry.content).catch(() => {})
    } else if (type === 'image') {
      store.copyImage(entry.content, {
        mimeType: entry.metadata?.mimeType,
        width: entry.metadata?.width,
        height: entry.metadata?.height,
        fileName: entry.metadata?.fileName
      })
    }

    // モーダルへの貼り付けをデスクトップ全体へ伝播させない。
    // input/change の同期処理で表示中のダイアログが変わった場合も再確認する。
    if (target && !canPaste(target, false)) return success
    const recipient = target?.closest('[data-dialog-id], [data-txun-desktop-dialog]') ?? window
    recipient.dispatchEvent(new CustomEvent(`txun:clipboard-paste-${type}`, { detail: { entry, target } }))
    return success
  }

  return {
    history: computed(() => store.history),
    filteredHistory: computed(() => store.filteredHistory),
    currentEntry: computed(() => store.currentEntry),
    pinnedEntries: computed(() => store.pinnedEntries),
    isQuickHistoryOpen: computed(() => store.isQuickHistoryOpen),
    activeFilter: computed(() => store.activeFilter),
    searchQuery: computed(() => store.searchQuery),
    totalCount: computed(() => store.totalCount),
    copyText: store.copyText.bind(store),
    copyImage: store.copyImage.bind(store),
    copyFiles: store.copyFiles.bind(store),
    addEntry: store.addEntry.bind(store),
    togglePin: store.togglePin.bind(store),
    removeEntry: store.removeEntry.bind(store),
    clearHistory: store.clearHistory.bind(store),
    confirmClearHistory,
    openQuickHistory: store.openQuickHistory.bind(store),
    closeQuickHistory: store.closeQuickHistory.bind(store),
    toggleQuickHistory: store.toggleQuickHistory.bind(store),
    setSearchQuery: store.setSearchQuery.bind(store),
    setActiveFilter: store.setActiveFilter.bind(store),
    syncFromNativeClipboard: store.syncFromNativeClipboard.bind(store),
    pasteEntry,
    insertTextToActiveElement
  }
}

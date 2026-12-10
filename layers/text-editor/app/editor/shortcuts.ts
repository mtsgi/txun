import * as commands from '@codemirror/commands'
import { startCompletion } from '@codemirror/autocomplete'
import { gotoLine, openSearchPanel, selectNextOccurrence } from '@codemirror/search'
import { foldCode, unfoldCode } from '@codemirror/language'
import type { Command } from '@codemirror/view'

export const appKeys = {
  newDocument: 'Mod+n',
  open: 'Mod+o',
  save: 'Mod+s',
  saveAs: 'Mod+Shift+s',
  closeTab: 'Mod+Alt+w',
  nextTab: 'Alt+PageDown',
  previousTab: 'Alt+PageUp',
  togglePreview: 'Mod+Alt+p'
}

export const editorKeys = {
  undo: 'Mod+z',
  redo: 'Mod+Shift+z',
  search: 'Mod+f',
  replace: 'Mod+h',
  gotoLine: 'Mod+g',
  comment: 'Mod+/',
  completion: 'Ctrl+Space',
  indent: 'Tab',
  unindent: 'Shift+Tab',
  moveUp: 'Alt+ArrowUp',
  moveDown: 'Alt+ArrowDown',
  copyUp: 'Alt+Shift+ArrowUp',
  copyDown: 'Alt+Shift+ArrowDown',
  cursorAbove: 'Alt+Shift+PageUp',
  cursorBelow: 'Alt+Shift+PageDown',
  selectNext: 'Mod+d',
  fold: 'Mod+Shift+[',
  unfold: 'Mod+Shift+]'
}

export const defaultKeys = { ...appKeys, ...editorKeys }
export type ShortcutId = keyof typeof defaultKeys
export type EditorAction = keyof typeof editorKeys
export type ShortcutOverrides = Partial<Record<ShortcutId, string>>

export const editorCommands: Omit<Record<EditorAction, Command>, 'undo' | 'redo'> = {
  search: openSearchPanel,
  replace(view) {
    openSearchPanel(view)
    view.dom.querySelector<HTMLInputElement>('.cm-search input[name="replace"]')?.focus()
    return true
  },
  gotoLine,
  comment: commands.toggleComment,
  completion: startCompletion,
  indent: commands.indentWithTab.run!,
  unindent: commands.indentLess,
  moveUp: commands.moveLineUp,
  moveDown: commands.moveLineDown,
  copyUp: commands.copyLineUp,
  copyDown: commands.copyLineDown,
  cursorAbove: commands.addCursorAbove,
  cursorBelow: commands.addCursorBelow,
  selectNext: selectNextOccurrence,
  fold: foldCode,
  unfold: unfoldCode
}

export function platformKey(key: string, mac: boolean): string {
  return key.replace(/^Mod\+/, mac ? 'Meta+' : 'Ctrl+')
}

export function isMac(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
}

export function canonicalKey(key: string): string {
  return key.toLowerCase().split('+').sort().join('+')
}

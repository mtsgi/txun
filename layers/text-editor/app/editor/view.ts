import { autocompletion, closeBrackets, completeAnyWord } from '@codemirror/autocomplete'
import { defaultKeymap, insertNewline, temporarilySetTabFocusMode } from '@codemirror/commands'
import { bracketMatching, foldGutter, HighlightStyle, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, Prec, Transaction } from '@codemirror/state'
import type { ChangeSet, Extension } from '@codemirror/state'
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, highlightWhitespace, keymap, lineNumbers } from '@codemirror/view'
import type { KeyBinding } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { indentationMarkers } from '@replit/codemirror-indentation-markers'
import { restoreSelection } from './document'
import type { Tab } from './document'
import { loadLanguage } from './languages'
import type { LanguageId } from './formats'
import type { EditorSettings } from './settings'
import { editorCommands } from './shortcuts'
import type { EditorAction } from './shortcuts'

const style = EditorView.theme({
  '&': { height: '100%', color: 'var(--ui-text)', backgroundColor: 'var(--ui-bg)' },
  '.cm-scroller': { fontFamily: 'var(--txun-editor-font, inherit)', fontSize: 'var(--txun-editor-size, 1rem)', lineHeight: '1.6' },
  '.cm-content': { caretColor: 'var(--ui-text)', padding: '8px 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--ui-text)' },
  '.cm-gutters': { backgroundColor: 'var(--ui-bg-elevated)', color: 'var(--ui-text-muted)', borderRight: '1px solid var(--ui-border)' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--ui-text) 7%, transparent)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'color-mix(in srgb, var(--ui-primary) 32%, transparent)' },
  '.cm-panels': { backgroundColor: 'var(--ui-bg-elevated)', color: 'var(--ui-text)' },
  '.cm-textfield, .cm-button': { color: 'var(--ui-text)', background: 'var(--ui-bg)', borderColor: 'var(--ui-border)', borderRadius: '4px' },
  '.cm-panel.cm-search': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px', paddingInlineEnd: '24px' },
  '.cm-tooltip': { backgroundColor: 'var(--ui-bg-elevated)', borderColor: 'var(--ui-border)', color: 'var(--ui-text)' }
})

const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.operatorKeyword, tags.moduleKeyword], color: 'light-dark(#61309b, #e0abff)' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp, tags.inserted], color: 'light-dark(#136c36, #90e3aa)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'light-dark(#2349a5, #abc8ff)' },
  { tag: [tags.typeName, tags.className, tags.tagName], color: 'light-dark(#005d75, #96deea)' },
  { tag: [tags.comment, tags.meta], color: 'var(--ui-text-muted)' },
  { tag: [tags.heading, tags.strong], fontWeight: 'bold' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: [tags.link, tags.url], color: 'var(--ui-primary)', textDecoration: 'underline' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: [tags.invalid, tags.deleted], color: 'var(--ui-error)' }
])

export type ViewConfig = {
  settings: EditorSettings
  dark: boolean
  language: LanguageId
  limited: boolean
  shortcuts: Partial<Record<EditorAction, string>>
  phrases: Record<string, string>
  label: string
}

const excluded = new Set([
  ...Object.values(editorCommands),
  ...defaultKeymap.filter(binding => binding.key === 'Alt-ArrowUp' || binding.key === 'Alt-ArrowDown')
    .flatMap(binding => binding.run ? [binding.run] : [])
])

function cmKey(key: string): string {
  return key.split('+').map(part => part === 'Meta' ? 'Cmd' : part).join('-')
}

export function mountEditor(host: HTMLElement, tab: Tab, initial: ViewConfig, handlers: {
  change: () => void
  selection: (line: number, column: number) => void
  shortcutAllowed: () => boolean
  languageError: (error: unknown) => void
}) {
  const doc = tab.document
  tab.hasEditor = true
  const language = new Compartment()
  const config = new Compartment()
  let incoming: ChangeSet | undefined
  let version = 0
  let destroyed = false
  let scrollRestored = false
  let lastLanguage: LanguageId | undefined

  function run(action: EditorAction): boolean {
    if (!handlers.shortcutAllowed() || doc.locked || view.composing) return false
    if (action === 'undo' || action === 'redo') return doc.history(tab.id, action)
    return editorCommands[action](view)
  }

  function configuration({ settings, dark, limited, shortcuts }: ViewConfig): Extension {
    const bindings: KeyBinding[] = Object.entries(shortcuts).flatMap(([id, key]) => key
      ? [{ key: cmKey(key), run: () => run(id as EditorAction), preventDefault: true }]
      : [])
    bindings.push({ key: 'Escape', run: temporarilySetTabFocusMode })
    if (!settings.autoIndent) bindings.unshift({ key: 'Enter', run: insertNewline }, { key: 'Shift-Enter', run: insertNewline })
    return [
      Prec.highest(keymap.of(bindings)),
      keymap.of(searchKeymap.filter(binding => !binding.key || !['Mod-f', 'Mod-g', 'Mod-d', 'Mod-Alt-g'].includes(binding.key))),
      keymap.of(defaultKeymap.filter(binding => !binding.run || !excluded.has(binding.run))),
      EditorView.darkTheme.of(dark),
      indentUnit.of(settings.indentation === 'tabs' ? '\t' : ' '.repeat(settings.tabWidth)),
      EditorState.tabSize.of(settings.tabWidth),
      settings.lineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : [],
      settings.wrap ? EditorView.lineWrapping : [],
      settings.autoIndent ? indentOnInput() : [],
      settings.brackets ? closeBrackets() : [],
      settings.whitespace ? highlightWhitespace() : [],
      !limited ? [foldGutter(), indentationMarkers(), highlightSelectionMatches()] : [],
      settings.highlighting && !limited ? syntaxHighlighting(highlight) : [],
      settings.completion && !limited ? autocompletion() : []
    ]
  }

  const view = new EditorView({
    parent: host,
    state: EditorState.create({
      doc: doc.state.doc,
      selection: restoreSelection(tab.view, doc.state.doc.length),
      extensions: [
        style, drawSelection(), highlightActiveLine(), bracketMatching(), search(),
        EditorState.allowMultipleSelections.of(true),
        EditorState.languageData.of(() => [{ autocomplete: completeAnyWord }]),
        EditorState.phrases.of(initial.phrases),
        EditorView.contentAttributes.of({ 'aria-label': initial.label }),
        EditorState.transactionFilter.of(transaction => transaction.docChanged && doc.locked && !transaction.annotation(Transaction.remote) ? [] : transaction),
        EditorView.updateListener.of((update) => {
          if (update.selectionSet || update.docChanged) reportSelection()
        }),
        EditorView.domEventHandlers({
          compositionend: () => {
            // CodeMirror consumes the final DOM change before applying queued changes.
            window.setTimeout(flushIncoming, 50)
          }
        }),
        config.of(configuration(initial)),
        language.of([])
      ]
    }),
    dispatchTransactions(transactions, editor) {
      editor.update(transactions)
      for (const transaction of transactions) {
        if (!transaction.docChanged || transaction.annotation(Transaction.remote)) continue
        const local = transaction.changes
        const remote = incoming
        const changes = remote ? local.map(remote) : local
        const mapped = remote?.map(local, true)
        if (mapped) incoming = mapped
        doc.edit(tab.id, {
          changes,
          selection: mapped ? transaction.newSelection.map(mapped) : transaction.newSelection,
          annotations: [
            Transaction.time.of(transaction.annotation(Transaction.time) ?? Date.now()),
            Transaction.userEvent.of(transaction.annotation(Transaction.userEvent) ?? 'input')
          ]
        }, remote ? transaction.startState.selection.map(remote) : transaction.startState.selection)
        handlers.change()
      }
    }
  })

  const detach = doc.attach(tab.id, (changes, selection, reset) => {
    if (reset) {
      incoming = undefined
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: doc.state.doc },
        selection: restoreSelection(tab.view, doc.state.doc.length),
        annotations: Transaction.remote.of(true)
      })
    } else if (changes.empty && !selection) {
      return
    } else if (incoming || view.composing || view.compositionStarted) {
      incoming = incoming ? incoming.compose(changes) : changes
    } else {
      view.dispatch({ changes, selection, annotations: Transaction.remote.of(true) })
    }
  })

  function flushIncoming() {
    if (destroyed || !incoming) return
    if (view.compositionStarted) {
      window.setTimeout(flushIncoming, 50)
      return
    }
    const changes = incoming
    incoming = undefined
    view.dispatch({ changes, annotations: Transaction.remote.of(true) })
  }

  function reportSelection() {
    const position = view.state.selection.main.head
    const line = view.state.doc.lineAt(position)
    handlers.selection(line.number, position - line.from + 1)
    tab.view.selection = view.state.selection.toJSON()
  }

  function capture() {
    tab.view.selection = (incoming ? view.state.selection.map(incoming) : view.state.selection).toJSON()
    if (!scrollRestored || !view.scrollDOM.getClientRects().length) return
    const { scrollTop, scrollLeft } = view.scrollDOM
    if (scrollTop === tab.view.top && scrollLeft === tab.view.left) return
    tab.view.top = scrollTop
    tab.view.left = scrollLeft
    handlers.change()
  }

  function scroll() {
    view.requestMeasure({
      read: () => ({ top: tab.view.top, left: tab.view.left }),
      write: ({ top, left }) => {
        view.scrollDOM.scrollTop = top
        view.scrollDOM.scrollLeft = left
        scrollRestored = true
      }
    })
  }

  function updateLanguage(next: ViewConfig) {
    const id = next.limited ? 'plain' : next.language
    if (id === lastLanguage) return
    lastLanguage = id
    const current = ++version
    void loadLanguage(id).then((extension) => {
      if (!destroyed && current === version) view.dispatch({ effects: language.reconfigure(extension ?? []) })
    }).catch((error: unknown) => {
      if (!destroyed && current === version) {
        lastLanguage = undefined
        view.dispatch({ effects: language.reconfigure([]) })
        handlers.languageError(error)
      }
    })
  }

  view.scrollDOM.addEventListener('scroll', capture, { passive: true })
  reportSelection()
  scroll()
  updateLanguage(initial)
  return {
    run,
    focus: () => view.focus(),
    get composing() { return view.compositionStarted },
    capture,
    setConfig(next: ViewConfig) {
      view.dispatch({ effects: config.reconfigure(configuration(next)) })
      updateLanguage(next)
    },
    destroy() {
      capture()
      detach()
      tab.hasEditor = false
      destroyed = true
      view.scrollDOM.removeEventListener('scroll', capture)
      view.destroy()
    }
  }
}

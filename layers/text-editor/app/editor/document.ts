import { history, invertedEffects, isolateHistory, redo, undo } from '@codemirror/commands'
import { EditorSelection, EditorState, MapMode, RangeSet, RangeValue, StateEffect, StateField, Transaction } from '@codemirror/state'
import type { ChangeSet, Text, TransactionSpec } from '@codemirror/state'
import { shallowReactive } from 'vue'
import type { FileRef, FileVersion } from '#layers/txunos-core/app/utils/filesystem-types'
import { separators } from './encoding'
import type { DecodedText, Encoding, LineEnding } from './encoding'
import type { LanguageId } from './formats'

class EndingMark extends RangeValue {
  override point = true
  override startSide = 1
  override endSide = 1
  override mapMode = MapMode.TrackAfter
  constructor(readonly ending: LineEnding) { super() }
}

type Format = { encoding: Encoding, bom: boolean, ending: LineEnding, marks: RangeSet<EndingMark> }
const setFormat = StateEffect.define<Format>()

const formatField = StateField.define<Format>({
  create: () => ({ encoding: 'utf8', bom: false, ending: 'LF', marks: RangeSet.empty }),
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setFormat)) return effect.value
    }
    return transaction.docChanged ? { ...value, marks: value.marks.map(transaction.changes) } : value
  }
})

function initialState(decoded: DecodedText): EditorState {
  const state = EditorState.create({
    doc: decoded.text,
    extensions: [
      EditorState.allowMultipleSelections.of(true),
      history(),
      formatField,
      invertedEffects.of((transaction) => {
        const before = transaction.startState.field(formatField)
        const after = transaction.state.field(formatField)
        return before === after || (before.marks === after.marks && before.ending === after.ending
          && before.bom === after.bom && before.encoding === after.encoding)
          ? []
          : [setFormat.of(before)]
      })
    ]
  })
  const { encoding, bom, ending, exceptions } = decoded
  const marks = RangeSet.of(exceptions.map(([position, style]) => new EndingMark(style).range(position)))
  return state.update({ effects: setFormat.of({ encoding, bom, ending, marks }), annotations: Transaction.addToHistory.of(false) }).state
}

export type ViewState = {
  selection: ReturnType<EditorSelection['toJSON']>
  top: number
  left: number
}

export type ViewPreferences = {
  language?: LanguageId
  tabWidth?: number
  indentation?: 'spaces' | 'tabs'
  wrap?: boolean
  preview?: 'edit' | 'split' | 'preview'
}

export type Tab = {
  id: string
  document: EditorDocument
  preferences: ViewPreferences
  view: ViewState
  hasEditor?: boolean
}

export type Conflict = { kind: 'changed' | 'missing' | 'unavailable' | 'moved', target?: FileRef }

type Receiver = (changes: ChangeSet, selection?: EditorSelection, reset?: boolean) => void

export class EditorDocument {
  state: EditorState
  file?: FileRef
  version?: FileVersion
  conflict?: Conflict
  size = 0
  revision = 0
  saving = false
  locked = false
  private saved?: { doc: Text, format: Format }
  private lastEditor?: string
  private receivers = new Map<string, Receiver>()

  constructor(readonly id: string, public name: string, decoded: DecodedText, saved = true) {
    this.state = initialState(decoded)
    if (saved) this.markSaved(this.state)
    return shallowReactive(this)
  }

  get format(): Format { return this.state.field(formatField) }
  get dirty(): boolean {
    const format = this.saved?.format
    return !this.saved?.doc.eq(this.state.doc) || !format
      || format.encoding !== this.format.encoding || format.bom !== this.format.bom
      || format.ending !== this.format.ending || !RangeSet.eq([format.marks], [this.format.marks])
  }

  attach(id: string, receive: Receiver): () => void {
    this.receivers.set(id, receive)
    return () => this.receivers.delete(id)
  }

  markSaved(state: EditorState) {
    this.saved = { doc: state.doc, format: state.field(formatField) }
  }

  edit(id: string, spec: TransactionSpec, before: EditorSelection) {
    if (this.locked) return
    if (!this.state.selection.eq(before)) {
      this.state = this.state.update({ selection: before, annotations: Transaction.addToHistory.of(false) }).state
    }
    const annotations = spec.annotations ? [spec.annotations].flat() : []
    if (this.lastEditor !== id) annotations.push(isolateHistory.of('before'))
    this.lastEditor = id
    const transaction = this.state.update({ ...spec, annotations, filter: false })
    this.state = transaction.state
    this.revision++
    for (const [target, receive] of this.receivers) {
      if (target !== id) receive(transaction.changes)
    }
  }

  history(id: string, operation: 'undo' | 'redo'): boolean {
    if (this.locked) return false
    this.lastEditor = undefined
    return (operation === 'undo' ? undo : redo)({
      state: this.state,
      dispatch: (transaction) => {
        this.state = transaction.state
        this.revision++
        for (const [target, receive] of this.receivers) {
          receive(transaction.changes, target === id ? transaction.selection : undefined)
        }
      }
    })
  }

  setOutput(encoding?: Encoding, ending?: LineEnding) {
    if (this.locked) return
    const format = { ...this.format }
    if (encoding !== undefined && format.encoding !== encoding) {
      format.encoding = encoding
      format.bom = encoding !== 'utf8' && encoding !== 'shift-jis'
    }
    if (ending !== undefined) {
      format.ending = ending
      format.marks = RangeSet.empty
    }
    this.state = this.state.update({ effects: setFormat.of(format), annotations: isolateHistory.of('full') }).state
    this.revision++
  }

  adopt(state: EditorState, saved: EditorState, version: FileVersion) {
    const changes = this.state.changes({ from: 0, to: this.state.doc.length, insert: state.doc })
    this.state = state
    this.lastEditor = undefined
    this.markSaved(saved)
    this.version = version
    this.size = version.size
    this.conflict = undefined
    this.revision++
    for (const receive of this.receivers.values()) receive(changes, undefined, true)
  }

  replace(decoded: DecodedText, version: FileVersion) {
    const changes = this.state.changes({ from: 0, to: this.state.doc.length, insert: decoded.text })
    this.state = initialState(decoded)
    this.lastEditor = undefined
    this.markSaved(this.state)
    this.version = version
    this.size = version.size
    this.conflict = undefined
    this.revision++
    for (const receive of this.receivers.values()) receive(changes, undefined, true)
  }
}

export function newViewState(): ViewState {
  return { selection: EditorSelection.single(0).toJSON(), top: 0, left: 0 }
}

export function restoreSelection(view: ViewState, length: number): EditorSelection {
  const selection = EditorSelection.fromJSON(view.selection)
  return EditorSelection.create(selection.ranges.map(range => EditorSelection.range(
    Math.min(range.anchor, length), Math.min(range.head, length)
  )), selection.mainIndex)
}

export function snapshotText(state: EditorState): DecodedText {
  const { encoding, bom, ending, marks } = state.field(formatField)
  const exceptions: DecodedText['exceptions'] = []
  const cursor = marks.iter()
  while (cursor.value) {
    exceptions.push([cursor.from, cursor.value.ending])
    cursor.next()
  }
  return { text: state.doc.toString(), encoding, bom, ending, exceptions }
}

export function serializeText(snapshot: DecodedText): string {
  if (!snapshot.exceptions.length) return snapshot.ending === 'LF' ? snapshot.text : snapshot.text.replaceAll('\n', separators[snapshot.ending])
  const exceptions = new Map(snapshot.exceptions)
  return snapshot.text.replace(/\n/g, (_, index: number) => separators[exceptions.get(index) ?? snapshot.ending])
}

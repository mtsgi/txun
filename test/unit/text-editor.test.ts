import { describe, expect, it } from 'vitest'
import { EditorSelection } from '@codemirror/state'
import { EditorDocument, serializeText, snapshotText } from '../../layers/text-editor/app/editor/document'
import { decodeText, encodeText, parseText, TextEncodingError } from '../../layers/text-editor/app/editor/encoding'
import { detectLanguage, formats } from '../../layers/text-editor/app/editor/formats'
import { editorFile, useLimitedFeatures } from '../../layers/text-editor/app/editor/file-io'

const selection = EditorSelection.single(0)
const text = (source: string) => ({ ...parseText(source), encoding: 'utf8' as const, bom: false })

describe('Text Editor formats and documents', () => {
  it('recognizes every registered format, exact file names and plain text fallback', () => {
    for (const [id, { extensions }] of Object.entries(formats)) {
      for (const extension of extensions) expect(detectLanguage('/dir/FILE.' + extension.toUpperCase())).toBe(id)
    }
    expect(detectLanguage('/Dockerfile')).toBe('dockerfile')
    expect(detectLanguage('/.bashrc')).toBe('shell')
    expect(detectLanguage('/Gemfile')).toBe('ruby')
    expect(detectLanguage('/unknown.42')).toBe('plain')
  })

  it.each([['utf8', false], ['utf8-bom', true], ['utf16le', true], ['utf16be', true], ['shift-jis', false]] as const)(
    'round trips %s without replacing Japanese characters',
    async (encoding, bom) => {
      const original = '日本語と髙\r\n本文\n終わり\r'
      const bytes = new Uint8Array(await encodeText(original, encoding, bom).arrayBuffer())
      const decoded = decodeText(bytes)
      expect(decoded.encoding).toBe(encoding)
      expect(decoded.bom).toBe(bom)
      expect(serializeText(decoded)).toBe(original)
    }
  )

  it('rejects invalid input and unrepresentable characters', () => {
    expect(() => decodeText(Uint8Array.of(0x82), 'shift-jis')).toThrow(TextEncodingError)
    expect(() => encodeText('😀', 'shift-jis', false)).toThrow(TextEncodingError)
    expect(() => encodeText('\ud800', 'utf8', false)).toThrow(TextEncodingError)
  })

  it('keeps the unchanged separators through editing and shared undo', () => {
    const document = new EditorDocument('doc', 'test.txt', text('a\r\nb\nc\rd\r\n'))
    const first: string[] = []
    const second: string[] = []
    document.attach('one', () => first.push(document.state.doc.toString()))
    document.attach('two', () => second.push(document.state.doc.toString()))
    document.edit('one', { changes: { from: 0, insert: '*' } }, selection)
    expect(first).toHaveLength(0)
    expect(second).toHaveLength(1)
    expect(serializeText(snapshotText(document.state))).toBe('*a\r\nb\nc\rd\r\n')
    document.edit('two', { changes: { from: 4, to: 5 } }, selection)
    expect(serializeText(snapshotText(document.state))).toBe('*a\r\nbc\rd\r\n')
    expect(document.history('one', 'undo')).toBe(true)
    expect(serializeText(snapshotText(document.state))).toBe('*a\r\nb\nc\rd\r\n')
    expect(document.history('two', 'undo')).toBe(true)
    expect(document.dirty).toBe(false)
    expect(document.history('two', 'redo')).toBe(true)
    expect(serializeText(snapshotText(document.state))).toBe('*a\r\nb\nc\rd\r\n')
  })

  it('retains edits made after the captured save and leaves output changes undoable', () => {
    const document = new EditorDocument('doc', 'test.txt', text('hello'))
    const saved = document.state
    document.edit('one', { changes: { from: 5, insert: ' later' } }, selection)
    document.markSaved(saved)
    expect(document.dirty).toBe(true)
    document.setOutput('utf16be', 'CRLF')
    expect(document.format.encoding).toBe('utf16be')
    expect(document.history('one', 'undo')).toBe(true)
    expect(document.format.encoding).toBe('utf8')
  })

  it('uses one captured file for decoding, progress and version', async () => {
    const file = new File(['file contents'], 'notes.txt', { lastModified: 10 })
    const progress: number[] = []
    const result = await editorFile(file, new AbortController().signal, count => progress.push(count))
    expect(result.decode().text).toBe('file contents')
    expect(result.version).toMatchObject({ size: file.size, lastModified: 10 })
    expect(progress.at(-1)).toBe(file.size)
    await expect(editorFile(file, AbortSignal.abort(), () => {})).rejects.toHaveProperty('name', 'AbortError')
    expect(useLimitedFeatures(10, 120_000)).toBe(true)
    expect(useLimitedFeatures(10, 10)).toBe(false)
  })
})

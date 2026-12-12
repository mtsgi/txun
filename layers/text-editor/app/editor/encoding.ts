export const encodings = ['utf8', 'utf8-bom', 'utf16le', 'utf16be', 'shift-jis'] as const
export const endings = ['LF', 'CRLF', 'CR'] as const
export type Encoding = typeof encodings[number]
export type LineEnding = typeof endings[number]

export const encodingLabels: Record<Encoding, string> = {
  'utf8': 'UTF-8',
  'utf8-bom': 'UTF-8 BOM',
  'utf16le': 'UTF-16 LE',
  'utf16be': 'UTF-16 BE',
  'shift-jis': 'Shift_JIS (Windows-31J)'
}
export const separators: Record<LineEnding, string> = { LF: '\n', CRLF: '\r\n', CR: '\r' }

export interface DecodedText {
  text: string
  encoding: Encoding
  bom: boolean
  ending: LineEnding
  exceptions: [number, LineEnding][]
}

export class TextEncodingError extends Error {}

function detectedBom(bytes: Uint8Array): Encoding | undefined {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf8-bom'
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf16le'
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf16be'
}

function decode(bytes: Uint8Array, encoding: Encoding, bom: boolean): string {
  const label = encoding.startsWith('utf8') ? 'utf-8' : encoding === 'utf16le' ? 'utf-16le' : encoding === 'utf16be' ? 'utf-16be' : 'shift_jis'
  const start = bom ? encoding === 'utf8-bom' ? 3 : 2 : 0
  return new TextDecoder(label, { fatal: true, ignoreBOM: true }).decode(bytes.subarray(start))
}

function guessUtf16(bytes: Uint8Array): Encoding | undefined {
  if (bytes.length % 2 || bytes.length < 2) return
  let even = 0
  let odd = 0
  const samples = Math.min(bytes.length / 2, 2048)
  for (let i = 0; i < samples * 2; i += 2) {
    if (bytes[i] === 0) even++
    if (bytes[i + 1] === 0) odd++
  }
  if (odd / samples >= 0.3 && even === 0) return 'utf16le'
  if (even / samples >= 0.3 && odd === 0) return 'utf16be'
}

function readFormat(bytes: Uint8Array, selected?: Encoding) {
  const originalBom = detectedBom(bytes)
  if (selected || originalBom) {
    const encoding = selected ?? originalBom!
    const bom = originalBom === encoding
    return { text: decode(bytes, encoding, bom), encoding, bom }
  }
  const utf16 = guessUtf16(bytes)
  if (utf16) return { text: decode(bytes, utf16, false), encoding: utf16, bom: false }
  for (const encoding of ['utf8', 'shift-jis'] as const) {
    try {
      const text = decode(bytes, encoding, false)
      let binary = false
      for (let index = 0; index < text.length; index++) {
        const code = text.charCodeAt(index)
        if (code <= 8 || (code >= 14 && code <= 31)) {
          binary = true
          break
        }
      }
      if (!binary) return { text, encoding, bom: false }
    } catch {
      // The next candidate must decode without replacements too.
    }
  }
  throw new TextEncodingError('Unknown encoding')
}

function lineEnding(sequence: string): LineEnding {
  return sequence === '\r\n' ? 'CRLF' : sequence === '\r' ? 'CR' : 'LF'
}

export function parseText(text: string): Pick<DecodedText, 'text' | 'ending' | 'exceptions'> {
  const counts = new Map<LineEnding, number>()
  const normalized = text.replace(/\r\n|\r|\n/g, (sequence: string) => {
    const ending = lineEnding(sequence)
    counts.set(ending, (counts.get(ending) ?? 0) + 1)
    return '\n'
  })
  const ending = [...counts].sort((left, right) => right[1] - left[1])[0]?.[0] ?? 'LF'
  const exceptions: DecodedText['exceptions'] = []
  if (counts.size > 1) {
    let offset = 0
    for (const match of text.matchAll(/\r\n|\r|\n/g)) {
      const sequence = match[0]
      const style = lineEnding(sequence)
      if (style !== ending) exceptions.push([match.index - offset, style])
      offset += sequence.length - 1
    }
  }
  return { text: normalized, ending, exceptions }
}

export function decodeText(bytes: Uint8Array, selected?: Encoding): DecodedText {
  try {
    const result = readFormat(bytes, selected)
    return { ...parseText(result.text), encoding: result.encoding, bom: result.bom }
  } catch {
    throw new TextEncodingError('Invalid or unknown encoding')
  }
}

let windows31j: Map<string, number> | undefined

function windows31jTable(): Map<string, number> {
  if (windows31j) return windows31j
  const decoder = new TextDecoder('shift_jis', { fatal: true })
  const table = new Map<string, number>()
  const add = (bytes: number[], packed: number) => {
    try {
      const text = decoder.decode(Uint8Array.from(bytes))
      if ([...text].length === 1 && !table.has(text)) table.set(text, packed)
    } catch {
      // Unassigned byte sequences are not representable.
    }
  }
  for (let byte = 0; byte < 256; byte++) add([byte], byte)
  for (let lead = 0x81; lead <= 0xfc; lead++) {
    if (lead > 0x9f && lead < 0xe0) continue
    for (let trail = 0x40; trail <= 0xfc; trail++) add([lead, trail], (lead << 8) | trail)
  }
  return windows31j = table
}

export function encodeText(text: string, encoding: Encoding, bom: boolean): Blob {
  if (/[\ud800-\udfff]/u.test(text)) throw new TextEncodingError('Invalid UTF-16 surrogate')
  if (encoding === 'utf8' || encoding === 'utf8-bom') {
    return new Blob([...(encoding === 'utf8-bom' ? [Uint8Array.of(0xef, 0xbb, 0xbf)] : []), new TextEncoder().encode(text)])
  }
  if (encoding === 'shift-jis') {
    const table = windows31jTable()
    const bytes = new Uint8Array(text.length * 2)
    let size = 0
    for (const character of text) {
      const code = table.get(character)
      if (code === undefined) throw new TextEncodingError('Character is not representable')
      if (code > 255) bytes[size++] = code >> 8
      bytes[size++] = code & 255
    }
    return new Blob([bytes.subarray(0, size)])
  }
  const littleEndian = encoding === 'utf16le'
  const bytes = new DataView(new ArrayBuffer((text.length + Number(bom)) * 2))
  if (bom) bytes.setUint16(0, 0xfeff, littleEndian)
  for (let i = 0; i < text.length; i++) bytes.setUint16((i + Number(bom)) * 2, text.charCodeAt(i), littleEndian)
  return new Blob([bytes.buffer])
}

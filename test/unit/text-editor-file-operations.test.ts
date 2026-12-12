import { describe, expect, it, vi } from 'vitest'
import { fileRefKey } from '../../layers/core/app/composables/useFileBrowser'
import { createFileOperations } from '../../layers/text-editor/app/editor/file-operations'
import { markdownLinkKind } from '../../layers/text-editor/app/editor/markdown-links'

describe('Text Editor file reservations', () => {
  it('waits for a reservation on the normalized path and keeps other drives independent', async () => {
    const queue = createFileOperations()
    const key = fileRefKey({ mountId: 'local', path: '/notes.txt' })
    const alias = fileRefKey({ mountId: 'local', path: '/drafts/../notes.txt' })
    const external = fileRefKey({ mountId: 'external', path: '/notes.txt' })
    const writing = Promise.withResolvers<string>()
    const saved = queue.run([key], () => writing.promise)
    const open = vi.fn(() => 'opened')
    const reader = queue.run([alias], open)
    await expect(queue.run([external], () => 'external')).resolves.toBe('external')
    expect(open).not.toHaveBeenCalled()
    writing.resolve('saved')
    await expect(saved).resolves.toBe('saved')
    await expect(reader).resolves.toBe('opened')
  })

  it('releases overlapping reservations after failure and cancellation', async () => {
    const queue = createFileOperations()
    const writing = Promise.withResolvers<string>()
    const failed = queue.run(['a'], () => writing.promise)
    const cancelled = vi.fn(() => false)
    const batch = queue.run(['b', 'a', 'b'], cancelled)
    const final = vi.fn(() => 'ready')
    const reader = queue.run(['a', 'b'], final)
    expect(cancelled).not.toHaveBeenCalled()
    expect(final).not.toHaveBeenCalled()
    writing.reject(new Error('failed write'))
    await expect(failed).rejects.toThrow('failed write')
    await expect(batch).resolves.toBe(false)
    await expect(reader).resolves.toBe('ready')
    expect(final).toHaveBeenCalledOnce()
  })
})

describe('Markdown link classification', () => {
  it.each([
    'txun://docs/guide/getting-started#doc-structure',
    'custom://router/page',
    'https://example.com/docs',
    'http://example.com/',
    'mailto:docs@example.com'
  ])('leaves resolution of %s to Intent', (href) => {
    expect(markdownLinkKind(href)).toBe('url')
  })

  it.each(['javascript:alert(0)', '  JaVaScRiPt:alert(0)', 'java\nscript:alert(0)', 'data:text/html,hello', 'file:///notes.txt', 'blob:https://example.com/id'])(
    'blocks %s before delivery',
    (href) => {
      expect(markdownLinkKind(href)).toBe('blocked')
    }
  )

  it.each(['#heading', '../notes.txt', '//example.com/notes'])('preserves the relative handling of %s', (href) => {
    expect(markdownLinkKind(href)).toBe('relative')
  })
})

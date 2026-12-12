import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, expect, it, vi } from 'vitest'
import { createSessionStorage } from '../../layers/text-editor/app/editor/session'
import type { EditorSession } from '../../layers/text-editor/app/editor/session'

function record(id: string, name: string): EditorSession {
  return {
    id,
    schema: 1,
    updated: Date.now(),
    windows: [{ active: 0, tabs: [{ documentId: 'draft', preferences: {}, view: { selection: { main: 0, ranges: [] }, left: 0, top: 0 } }] }],
    documents: [{ id: 'draft', name }]
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('keeps distinct checkpoint IDs even when browser tabs start with the same sessionStorage hint', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  const hints = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => hints.get(key), setItem: (key: string, id: string) => hints.set(key, id) })
  const first = createSessionStorage()
  const second = createSessionStorage()
  const revisit = createSessionStorage()
  expect(first.id).not.toBe(second.id)
  await first.write(record(first.id, 'first'))
  await second.write(record(second.id, 'second'))
  await first.write(record(first.id, 'edited in first tab'))
  expect(await revisit.list()).toEqual([])
  first.release()
  second.release()
  expect((await revisit.list()).map(item => item.documents[0]?.name).sort()).toEqual(['edited in first tab', 'second'])
})

it('preserves the original when the replacement and consumption transaction fails', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  const first = createSessionStorage()
  const second = createSessionStorage()
  const original = record(first.id, 'original')
  await first.write(original)
  first.release()
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
    throw new DOMException('Storage full', 'QuotaExceededError')
  })
  await expect(second.write(record(second.id, 'replacement'), original)).rejects.toHaveProperty('name', 'QuotaExceededError')
  put.mockRestore()
  expect(await second.list()).toEqual([original])
  await second.write(record(second.id, 'replacement'), original)
  expect(await second.list()).toEqual([])
  second.release()
  expect((await first.list())[0]?.documents[0]?.name).toBe('replacement')
})

import { useAppStorage } from '#layers/txunos-core/app/composables/useAppStorage'
import type { FileRef, FileVersion } from '#layers/txunos-core/app/utils/filesystem-types'
import type { DecodedText } from './encoding'
import type { ViewPreferences, ViewState } from './document'

export interface SessionDocument {
  id: string
  name: string
  file?: FileRef
  version?: FileVersion
  draft?: DecodedText
}

export interface SessionWindow {
  tabs: { documentId: string, preferences: ViewPreferences, view: ViewState }[]
  active: number
  bounds?: { x: number, y: number, width: number, height: number, virtualDesktopId: string }
}

export interface EditorSession {
  id: string
  schema: 1
  updated: number
  windows: SessionWindow[]
  documents: SessionDocument[]
}

const leaseName = (id: string) => 'txun:text-editor:session:' + id

export function createSessionStorage() {
  const id = crypto.randomUUID()
  const storage = useAppStorage('text-editor')
  let held: (() => void) | undefined
  const locks = navigator.locks

  const ready = locks?.request(leaseName(id), () => new Promise<void>((resolve) => {
    held = resolve
  }))
  void ready?.catch(() => {})

  async function list(): Promise<EditorSession[]> {
    const records = (await storage.entries<EditorSession>('session:')).map(([, value]) => value)
    const active = await locks?.query().catch(() => undefined)
    const names = new Set(active?.held?.map(lock => lock.name))
    return records.filter(item => item.schema === 1 && item.id !== id && item.windows.length && !names.has(leaseName(item.id)))
      .sort((a, b) => b.updated - a.updated)
  }

  async function write(session: EditorSession, consume?: EditorSession): Promise<void> {
    await storage.transaction([
      { key: 'session:' + id, value: session.windows.length ? session : undefined },
      ...(consume ? [{ key: 'session:' + consume.id, expected: consume }] : [])
    ])
  }

  async function claim<T>(session: EditorSession, use: (consume?: EditorSession) => Promise<T>): Promise<T | undefined> {
    if (!locks) return use()
    return locks.request(leaseName(session.id), { ifAvailable: true }, async lock => lock ? use(session) : undefined)
  }

  return { id, list, write, claim, release: () => held?.() }
}

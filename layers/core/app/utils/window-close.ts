import { shallowReactive, toRaw } from 'vue'

/** A close request's stable set of windows and a way to surface window-owned dialogs. */
export interface WindowCloseContext {
  windowIds: readonly string[]
  present: (windowId: string) => void
  isCurrent: () => boolean
}

/** Validate immediately before commit. Commit runs only after all guards approve. */
export interface WindowCloseApproval {
  validate?: () => boolean
  commit?: () => boolean | Promise<boolean>
  settled?: (closed: boolean) => void
}

/** Return false to keep the windows open. */
export type WindowCloseGuard = (context: WindowCloseContext) => boolean | WindowCloseApproval | Promise<boolean | WindowCloseApproval>

interface CloseRequest {
  key: string
  targets: () => string[] | undefined
  present: WindowCloseContext['present']
  remove: (ids: readonly string[]) => void
}

function createCoordinator() {
  const guards = shallowReactive(new Map<string, WindowCloseGuard>())
  const pending = new Map<string, Promise<boolean>>()
  let tail = Promise.resolve()

  function request({ key, targets, present, remove }: CloseRequest): Promise<boolean> {
    const previous = pending.get(key)
    if (previous) return previous
    const initial = targets()
    if (!initial) return Promise.resolve(false)
    if (!pending.size && !initial.some(id => guards.has(id))) {
      remove(initial)
      return Promise.resolve(true)
    }

    const task = tail.then(async () => {
      const windowIds = targets()
      if (!windowIds) return false
      const approvals: WindowCloseApproval[] = []
      const sameTargets = () => {
        const current = targets()
        return current?.length === windowIds.length && windowIds.every(id => current.includes(id))
      }
      const context: WindowCloseContext = { windowIds: Object.freeze(windowIds), present, isCurrent: sameTargets }
      let closed = false
      try {
        for (const id of windowIds) {
          const guard = guards.get(id)
          if (!guard) continue
          if (!sameTargets()) return false
          present(id)
          const decision = await guard(context)
          if (decision === false) return false
          if (decision !== true) approvals.push(decision)
        }
        if (!sameTargets() || approvals.some(approval => approval.validate?.() === false)) return false
        for (const approval of approvals) {
          if (approval.commit && !await approval.commit()) return false
        }
        if (!sameTargets()) return false
        remove(windowIds)
        closed = true
        return true
      } catch (error) {
        console.error('Window close guard failed', error)
        return false
      } finally {
        for (const approval of approvals) approval.settled?.(closed)
      }
    }).finally(() => pending.delete(key))
    pending.set(key, task)
    tail = task.then(() => {}, () => {})
    return task
  }

  return { guards, request }
}

const coordinators = new WeakMap<object, ReturnType<typeof createCoordinator>>()

export function windowCloseCoordinator(owner: object) {
  const key = toRaw(owner)
  let coordinator = coordinators.get(key)
  if (!coordinator) {
    coordinator = createCoordinator()
    coordinators.set(key, coordinator)
  }
  return coordinator
}

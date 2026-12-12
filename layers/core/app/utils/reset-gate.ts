// localStorage makes the gate visible synchronously to openWindow, even before
// a new document has subscribed to BroadcastChannel. A Web Lock owns its lifetime.
export const resetPrefix = 'txun:reset:'
const local = new Map<string, string>()
export function resetToken(id: string) {
  try {
    return globalThis.localStorage?.getItem(resetPrefix + id) ?? undefined
  } catch {
    return undefined
  }
}
export function resetting(id: string) {
  return local.has(id) || !!resetToken(id)
}
export function holdReset(id: string, token: string) {
  local.set(id, token)
}
export function releaseReset(id: string, token: string) {
  if (local.get(id) === token) local.delete(id)
  if (resetToken(id) === token) localStorage.removeItem(resetPrefix + id)
}

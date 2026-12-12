// localStorage makes the gate visible synchronously to openWindow, even before
// a new document has subscribed to BroadcastChannel. A Web Lock owns its lifetime.
export const resetPrefix = 'txun:reset:'
const local = new Map<string, string>()
export function resetToken(id: string) {
  try {
    return globalThis.localStorage?.getItem(resetPrefix + id)?.replace(/^prepare:/, '')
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

// Only tabs currently closing existing windows can persist a checkpoint.
// Launches remain blocked throughout both phases, including in those tabs.
const closing = new Map<string, string>()
export function preparing(id: string, token: string) {
  return localStorage.getItem(resetPrefix + id) === 'prepare:' + token
}

export function storageBlocked(id: string) {
  const token = closing.get(id)
  return token && preparing(id, token) ? false : resetting(id)
}

export async function duringClose(id: string, token: string, close: () => Promise<boolean>) {
  if (!preparing(id, token)) return false
  closing.set(id, token)
  try {
    return await close()
  } finally {
    if (closing.get(id) === token) closing.delete(id)
  }
}

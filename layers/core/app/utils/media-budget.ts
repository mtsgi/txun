// Hold the reservation until the browser operation settles, even if the
// consumer already timed out. Waiting requests can leave the queue immediately.
export function budget(limit: number) {
  let remaining = limit
  const queue: (() => void)[] = []
  function pump() {
    queue[0]?.()
  }
  return async function run<T>(cost: number, signal: AbortSignal, execute: () => Promise<T>) {
    signal.throwIfAborted()
    if (!(cost > 0 && cost <= limit)) throw new RangeError('Invalid reservation')
    await new Promise<void>((resolve, reject) => {
      function abort() {
        queue.splice(queue.indexOf(acquire), 1)
        reject(signal.reason)
        pump()
      }
      function acquire() {
        if (cost > remaining) return
        signal.removeEventListener('abort', abort)
        remaining -= cost
        queue.shift()
        resolve()
        pump()
      }
      signal.addEventListener('abort', abort, { once: true })
      queue.push(acquire)
      pump()
    })
    try {
      signal.throwIfAborted()
      return await execute()
    } finally {
      remaining += cost
      pump()
    }
  }
}

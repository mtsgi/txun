/** Queue overlapping operations. A multi-file operation joins all queues before it starts. */
export function createFileOperations() {
  const pending = new Map<string, Promise<void>>()

  function run<T>(keys: readonly string[], operation: () => T | Promise<T>): Promise<T> {
    const unique = [...new Set(keys)]
    const result = Promise.all(unique.map(key => pending.get(key))).then(operation)
    const settled = result.then(() => {}, () => {})
    for (const key of unique) pending.set(key, settled)
    void settled.then(() => {
      for (const key of unique) {
        if (pending.get(key) === settled) pending.delete(key)
      }
    })
    return result
  }

  return { run }
}

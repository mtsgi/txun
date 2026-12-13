// #region shared-preview
import type { FileSystemEntry } from '#layers/txunos-core/app/utils/filesystem-types'

export function usePreviewExample() {
  const service = useThumbnail()
  let controller = new AbortController()
  const unsubscribe = onStorageClear((id) => {
    if (id !== 'example') return
    controller.abort()
    controller = new AbortController()
  })
  onScopeDispose(() => {
    unsubscribe()
    controller.abort()
  })

  async function inspect(entry: FileSystemEntry) {
    const state = useAppStorage('example', 'cache')
    const { signal } = controller
    const preview = await service.request(entry, signal, 2)
    if (!preview || signal.aborted) return
    const { width, height } = preview
    try {
      await state.saveState('dimensions', { width, height })
      if (!signal.aborted) return preview.blob
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) throw error
    }
  }

  return { inspect }
}
// #endregion shared-preview

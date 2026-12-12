// #region shared-preview
import type { FileSystemEntry } from '#layers/txunos-core/app/utils/filesystem-types'

export function usePreviewExample() {
  const service = useThumbnail()
  const controller = new AbortController()
  onScopeDispose(() => controller.abort())

  async function inspect(entry: FileSystemEntry) {
    const state = useAppStorage('example', 'cache')
    const preview = await service.request(entry, controller.signal, 2)
    if (!preview || controller.signal.aborted) return
    const { width, height } = preview
    await state.saveState('dimensions', { width, height })
    return preview.blob
  }

  return { inspect }
}
// #endregion shared-preview

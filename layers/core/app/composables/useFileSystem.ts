import { storeToRefs } from 'pinia'
import { DEFAULT_MOUNT_ID } from '../utils/filesystem-storage'
import { resolveFsPath } from '../utils/filesystem-path'
import { useFileSystemStore } from '../stores/filesystem'

/** アプリ向けの明示参照型ファイルシステム API。 */
export function useFileSystem() {
  const store = useFileSystemStore()
  return {
    ...storeToRefs(store),
    defaultMountId: DEFAULT_MOUNT_ID,
    restoreMounts: store.restoreMounts,
    addMount: store.addMount,
    createDrive: store.createDrive,
    renameDrive: store.renameDrive,
    removeMount: store.removeMount,
    refreshPermission: store.requestMountPermission,
    refreshPersistence: store.refreshPersistence,
    requestPersistence: store.requestPersistence,
    estimateStorage: store.estimateStorage,
    measureDrive: store.measureDrive,
    listDirectory: store.listDirectory,
    stat: store.stat,
    readTextFile: store.readTextFile,
    readFileBlob: store.readFileBlob,
    writeTextFile: store.writeTextFile,
    writeFile: store.writeFile,
    mkdir: store.mkdir,
    touch: store.touch,
    deleteEntry: store.deleteEntry,
    copy: store.copy,
    move: store.move,
    rename: store.rename,
    exists: store.exists,
    subscribe: store.subscribe,
    resolvePath: resolveFsPath
  }
}

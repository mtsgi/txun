// 開発者向けに記載するエクスポートと、公開するストア・コンポーザブルメンバー。
const composable = (name, members) => [`composables/${name}.ts`, name, members]
const exportsFrom = (file, ...names) => names.map(name => [file, name])

export const apiSurface = {
  windows: [
    composable('useWindowManager'),
    ['stores/desktop.ts', 'useDesktopStore', ['registerApp', 'openWindow', 'getWindowById', 'focusWindow', 'minimizeWindow', 'restoreWindow', 'closeWindow']],
    ...exportsFrom('stores/desktop.ts', 'AppMeta', 'WindowState', 'AppFont'),
    ...exportsFrom('utils/window-manager.ts', 'WindowBounds', 'SnapZone', 'detectSnapZone', 'applySnapZone', 'clampPosition'),
    ['components/desktop/AppWindow.vue', 'DesktopAppWindow'],
    ['components/desktop/DesktopShell.vue', 'DesktopShell']
  ],
  desktops: [
    composable('useVirtualDesktop', ['addDesktop', 'removeDesktop', 'switchDesktop', 'renameDesktop', 'moveWindowToDesktop', 'nextDesktop', 'prevDesktop', 'openOverview', 'closeOverview']),
    ...exportsFrom('stores/desktop.ts', 'VirtualDesktop')
  ],
  filesystem: [
    composable('useFileSystem', ['restoreMounts', 'listDirectory', 'stat', 'readTextFile', 'readFileBlob', 'writeTextFile', 'writeFile', 'mkdir', 'copy', 'move', 'deleteEntry', 'subscribe']),
    composable('useFileFavorites'),
    ['stores/filesystem.ts', 'useFileSystemStore', ['createDrive', 'addMount', 'removeMount', 'requestMountPermission', 'estimateStorage', 'requestPersistence']],
    ...exportsFrom('stores/filesystem.ts', 'DEFAULT_MOUNT_ID', 'StoragePersistence'),
    ...exportsFrom('utils/filesystem-types.ts', 'FileRef', 'FileSystemMount', 'FileSystemEntry', 'FileTransferOptions', 'FileSystemChange', 'FileSystemErrorCode', 'DesktopFileSystemError'),
    ...exportsFrom('utils/filesystem-path.ts', 'normalizeFsPath', 'joinFsPath', 'resolveFsPath', 'basenameFsPath', 'dirnameFsPath')
  ],
  intent: [
    composable('useIntent', ['dispatchIntent', 'resolveCandidates']),
    composable('useAppIntent'),
    ...exportsFrom('utils/intent.ts', 'Intent', 'IntentAction', 'IntentData', 'IntentRule', 'IntentUrlCondition', 'IntentCandidate', 'IntentDispatchResult', 'IntentItemResult', 'IntentDefault', 'IntentKey'),
    ...exportsFrom('composables/useIntent.ts', 'IntentDispatchOptions'),
    ...exportsFrom('stores/intent.ts', 'IntentReceiver', 'IntentPreferences', 'IntentReuseScope')
  ],
  dialogs: [
    composable('useWindowDialog'),
    composable('useFileDialog'),
    ...exportsFrom('composables/useWindowDialog.ts', 'WindowDialogApi'),
    ...exportsFrom('stores/window-dialog.ts', 'WindowDialogOptions', 'WindowConfirmOptions', 'WindowPromptOptions'),
    ...exportsFrom('stores/file-dialog.ts', 'FileDialogOptions', 'FileDialogResult'),
    ['components/desktop/DesktopWindowDialog.vue', 'DesktopWindowDialog'],
    ['components/desktop/DesktopFileDialog.vue', 'DesktopFileDialog']
  ],
  communication: [
    composable('useDesktopNotification', ['notify', 'lastNotificationEvent']),
    composable('useClipboard'),
    ['stores/clipboard.ts', 'useClipboardStore', ['copyText', 'addEntry']],
    ...exportsFrom('stores/clipboard.ts', 'ClipboardEntry', 'ClipboardEntryMetadata', 'ClipboardType'),
    ...exportsFrom('composables/useDesktopNotification.ts', 'DesktopNotificationEvent')
  ],
  devices: [
    ['stores/device.ts', 'useDeviceStore', ['connectBluetooth', 'connectHid', 'connectSerial', 'initGamepad', 'destroyGamepad']],
    ['stores/camera.ts', 'useCameraStore', ['startStream', 'stopStream', 'capturePhoto']],
    ...exportsFrom('stores/device.ts', 'BluetoothDeviceMeta', 'HidDeviceMeta', 'SerialPortMeta', 'GamepadState'),
    ...exportsFrom('stores/camera.ts', 'CameraDevice', 'CameraSettings', 'CameraCapabilities', 'CameraConstraints', 'checkImageCaptureSupport')
  ],
  state: [
    composable('useDesktopStorage'),
    composable('useShortcuts', ['getShortcut', 'getShortcutKeys', 'getDefineShortcutKey']),
    ...exportsFrom('composables/useShortcuts.ts', 'SHORTCUT_DEFINITIONS', 'DEFAULT_SHORTCUTS', 'ShortcutActionId', 'ShortcutDefinition', 'stringifyKeyEvent', 'matchShortcut', 'formatShortcutKeys', 'toDefineShortcutKey')
  ]
}

// #region verified-save
export async function saveVerifiedText(windowId: string, text: string): Promise<boolean> {
  const filesystem = useFileSystem()
  const result = await useFileDialog(windowId).saveFile({
    suggestedName: 'notes.txt',
    verifyTargetVersion: true
  })
  if (!result) return false
  await filesystem.writeTextFile(result.file, text, {
    overwrite: result.overwrite,
    expectedVersion: result.expectedVersion,
    writeId: crypto.randomUUID()
  })
  return true
}
// #endregion verified-save

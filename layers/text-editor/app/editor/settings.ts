export const defaultSettings = {
  font: 'os',
  fontSize: 0,
  tabWidth: 2,
  indentation: 'spaces' as 'spaces' | 'tabs',
  lineNumbers: true,
  wrap: false,
  autoIndent: true,
  brackets: true,
  completion: true,
  highlighting: true,
  whitespace: false
}

export type EditorSettings = typeof defaultSettings

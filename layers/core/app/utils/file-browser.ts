import type { FileSystemEntry } from './filesystem-types'

/** ファイル種別の Lucide アイコン。 */
export function getFileIcon(entry: FileSystemEntry): string {
  if (entry.kind === 'directory') return 'i-lucide-folder'
  const ext = '.' + entry.path.split('.').pop()?.toLowerCase()
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico'].includes(ext)) {
    return 'i-lucide-file-image'
  }
  if (['.mp4', '.webm', '.ogg', '.mov', '.avi'].includes(ext)) {
    return 'i-lucide-file-video'
  }
  if (['.mp3', '.wav', '.m4a', '.flac'].includes(ext)) {
    return 'i-lucide-file-audio'
  }
  if (['.txt', '.md', '.json', '.js', '.ts', '.html', '.css', '.scss'].includes(ext)) {
    return 'i-lucide-file-code'
  }
  return 'i-lucide-file-text'
}

/** 拡張子に対応するファイル種別の表示名。 */
export function getFileTypeName(path: string): string {
  const ext = '.' + path.split('.').pop()?.toLowerCase()
  switch (ext) {
    case '.md': return 'Markdown'
    case '.txt': return 'Text Document'
    case '.json': return 'JSON Document'
    case '.js': return 'JavaScript'
    case '.ts': return 'TypeScript'
    case '.html': return 'HTML Document'
    case '.css': return 'CSS Style Sheet'
    case '.png': return 'PNG Image'
    case '.jpg':
    case '.jpeg': return 'JPEG Image'
    case '.gif': return 'GIF Image'
    case '.webp': return 'WebP Image'
    case '.mp4': return 'MP4 Video'
    case '.mp3': return 'MP3 Audio'
    default: return ext.toUpperCase().slice(1) + ' File'
  }
}

/** ファイルサイズの表示。 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

import { logError } from './logger'

/**
 * Build the public URL for a stored file.
 *
 * Files live in the uploads volume and are served by `src/routes/files.*`, which
 * re-checks that the record is publicly visible and that the filename matches
 * the one stored on the row.
 */
export function buildFileUrl(collection: string, recordId: string, filename: string): string {
  if (!recordId || !filename) {
    logError('buildFileUrl', 'Missing recordId or filename', { collection, recordId, filename })
    return ''
  }
  if (filename.startsWith('http')) {
    // Only allow same-origin relative paths stored as absolute URLs on our domain.
    try {
      const url = new URL(filename)
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return ''
      if (url.pathname.startsWith('/files/')) return url.pathname
      return ''
    } catch { return '' }
  }
  return `/files/${collection}/${recordId}/${filename}`
}

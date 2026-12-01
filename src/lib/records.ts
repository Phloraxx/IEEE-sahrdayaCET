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

/**
 * Escape a value for the record filter grammar (`src/server/collections/filter.ts`).
 *
 * Strings are single-quoted with internal quotes doubled, which is both the
 * grammar's rule and SQLite's literal syntax — the server binds the value rather
 * than interpolating it, so this is a correctness helper, not the injection
 * barrier.
 */
export function escapeFilterValue(value: string | number | boolean): string {
  if (typeof value === 'number') return String(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return `'${value.replace(/\0/g, '').replace(/'/g, "''")}'`
}


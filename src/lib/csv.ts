/**
 * CSV cells, escaped once.
 *
 * Two rules, both required:
 *   - RFC 4180 quoting, so a comma, quote or newline in a name cannot shift a row;
 *   - formula-injection protection, so a value a spreadsheet would evaluate
 *     (`=`, `+`, `-`, `@`, …) is prefixed with `'` and imported as text.
 *
 * The three administrative exports share this. They previously each carried a
 * copy, and one of the copies had drifted to plain quoting.
 */

const INJECTION_PREFIX = /^[=+\-\t\r@`|]/;

export function csvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (INJECTION_PREFIX.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

/** A complete CSV document with CRLF row separators. */
export function csvDocument(header: readonly string[], rows: ReadonlyArray<ReadonlyArray<string | number | boolean | null | undefined>>): string {
  const lines = [header.map(csvCell).join(","), ...rows.map((row) => row.map(csvCell).join(","))];
  return `${lines.join("\r\n")}\r\n`;
}

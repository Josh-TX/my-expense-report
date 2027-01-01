const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function build(y: number, m: number, d: number): string | undefined {
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return undefined
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

function fullYear(y: string): number {
  const n = parseInt(y, 10)
  if (y.length > 2) return n
  return n < 70 ? 2000 + n : 1900 + n
}

/**
 * Parses common date formats into "YYYY-MM-DD" (no timezone involved).
 * Supports YYYY-MM-DD[ T...], YYYY/M/D, M/D/YYYY, M/D/YY, M-D-YYYY, "Mon D, YYYY", "D Mon YYYY".
 */
export function parseDate(input: string): string | undefined {
  const s = input.trim()
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|[T\s])/.exec(s)
  if (m) return build(+m[1], +m[2], +m[3])
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})(?:$|[T\s])/.exec(s)
  if (m) return build(fullYear(m[3]), +m[1], +m[2])
  m = /^([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(s)
  if (m) {
    const mi = MONTHS.indexOf(m[1].toLowerCase())
    if (mi >= 0) return build(+m[3], mi + 1, +m[2])
  }
  m = /^(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\.?,?\s+(\d{4})$/.exec(s)
  if (m) {
    const mi = MONTHS.indexOf(m[2].toLowerCase())
    if (mi >= 0) return build(+m[3], mi + 1, +m[1])
  }
  return undefined
}

/** "2024-03-01", -1 -> "2024-02-29" */
export function addDays(s: string, days: number): string {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** "2024-03-05" -> "3/5/24" */
export function formatDate(s: string): string {
  const [y, m, d] = s.split('-')
  return `${+m}/${+d}/${y.slice(2)}`
}

export function todayString(): string {
  const n = new Date()
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
}

/** RFC3339 timestamp -> local "M/d/yy, h:mm:ss a" */
export function formatTimestamp(iso: string): string {
  const d = new Date(iso)
  if (isNaN(d.getTime())) return iso
  return d.toLocaleString('en-US', {
    year: '2-digit', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit',
  })
}

/** RFC3339 timestamp -> local "YYYY-MM-DD" */
export function timestampToDate(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

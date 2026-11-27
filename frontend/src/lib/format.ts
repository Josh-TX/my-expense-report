const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2024-03" -> "Mar 2024"; 2024 -> "2024" */
export function formatPeriod(p: string | number): string {
  if (typeof p === 'number') return String(p)
  return `${MONTHS[+p.slice(5, 7) - 1]} ${p.slice(0, 4)}`
}

/** cents -> "$1,234" (whole dollars) */
export function formatDollars(cents: number): string {
  return '$' + Math.round(cents / 100).toLocaleString('en-US')
}

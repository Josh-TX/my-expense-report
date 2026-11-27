const MONEY_RE = /^\$?[+-]?\$?[0-9]{1,3}(?:,?[0-9]{3})*(?:\.[0-9]{1,2})?$/

/** Parses "$1,234.56", "-12", "+3.5" into integer cents. Returns undefined if not a money string. */
export function parseMoney(str: string): number | undefined {
  str = str.trim()
  if (!MONEY_RE.test(str)) return undefined
  const negative = str.includes('-')
  const [whole, frac = ''] = str.replace(/[$,+-]/g, '').split('.')
  const cents = parseInt(whole, 10) * 100 + parseInt((frac + '00').slice(0, 2), 10)
  if (Number.isNaN(cents)) return undefined
  return negative ? -cents : cents
}

export function dollarsToCents(dollars: number): number {
  return Math.round(dollars * 100)
}

const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export function formatMoney(cents: number): string {
  return fmt.format(cents / 100)
}

export function sumCents(values: number[]): number {
  return values.reduce((a, b) => a + b, 0)
}

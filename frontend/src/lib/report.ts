import { sum, type Stats } from './stats'

export type ReportSpecialColumn = 'Total' | 'Expenses'
export type ReportHeader = { width: number; name: string; special?: ReportSpecialColumn }
export type ReportColumn = { catName?: string; subcatName?: string; special?: ReportSpecialColumn }
export type ReportSummary = { amountPerPeriod: number; trxnsPerPeriod: number; amountPerTrxn: number }
export type ReportCell = { amount: number; deviation: number }
/** `date` is a "YYYY-MM" month key, or a year number for yearly reports. */
export type ReportRow = { date: string | number; extrapolated: boolean; cells: ReportCell[] }
export type Report = {
  headerRows: ReportHeader[][]
  rows: ReportRow[]
  columns: ReportColumn[]
  columnSummaries: ReportSummary[]
}

/** Normalized per-column (or total) aggregate over all periods. Amounts are cents. */
type Agg = { sum: number; trxnCount: number; periods: number; mean: number; sd?: number }
/** Normalized per-period value. `ext` is the full-year extrapolation (== sum for months). */
type Item = { catName: string; subcatName?: string; sum: number; ext: number }

/** 0..1 severity (signed): how far a value is from its mean past the dead zone, scaled by the severe z-score. */
function getDeviation(amount: number, mean: number, sd: number | undefined, deadZoneCents: number, severeZ: number): number {
  if (sd == null) return 0
  const diff = amount - mean
  const sign = diff > 0 ? 1 : -1
  const zScore = Math.max(0, Math.abs(diff) - deadZoneCents) / sd
  return Math.min(1, zScore / severeZ) * sign
}

function summary(a: Agg): ReportSummary {
  return { amountPerPeriod: a.sum / a.periods, trxnsPerPeriod: a.trxnCount / a.periods, amountPerTrxn: a.sum / a.trxnCount }
}

function categoryHeaders(catNames: string[]): ReportHeader[][] {
  const first: ReportHeader[] = catNames.map((name) => ({ width: 1, name }))
  let totalName = 'total'
  if (catNames.includes('income')) {
    totalName = 'net expenses'
    first.splice(first.length - 1, 0, { width: 1, name: 'sum expenses', special: 'Expenses' })
  }
  first.push({ width: 1, name: totalName, special: 'Total' })
  return [first]
}

function subcategoryHeaders(subcats: { catName: string; subcatName: string }[]): ReportHeader[][] {
  const groups: { name: string; items: typeof subcats }[] = []
  for (const s of subcats) {
    const g = groups.find((z) => z.name === s.catName)
    if (g) g.items.push(s)
    else groups.push({ name: s.catName, items: [s] })
  }
  const first: ReportHeader[] = groups.map((g) => ({ width: g.items.length, name: g.name }))
  const second: ReportHeader[] = subcats.map((s) => ({ width: 1, name: s.subcatName }))
  let totalName = 'total'
  const income = groups.find((g) => g.name === 'income')
  if (income) {
    totalName = 'net expenses'
    const expenses: ReportHeader = { width: 1, name: 'sum expenses', special: 'Expenses' }
    first.splice(first.length - 1, 0, expenses)
    second.splice(second.length - income.items.length, 0, expenses)
  }
  const total: ReportHeader = { width: 1, name: totalName, special: 'Total' }
  first.push(total)
  second.push(total)
  return [first, second]
}

function headersToColumns(headers: ReportHeader[][]): ReportColumn[] {
  const out: ReportColumn[] = []
  let pos = 0
  for (const cat of headers[0]) {
    if (headers[1]) {
      for (const sub of headers[1].slice(pos, pos + cat.width)) {
        out.push({ catName: cat.special ? undefined : cat.name, subcatName: cat.special ? undefined : sub.name, special: cat.special })
      }
      pos += cat.width
    } else {
      out.push({ catName: cat.special ? undefined : cat.name, special: cat.special })
    }
  }
  return out
}

export function buildReport(stats: Stats, isYearly: boolean, subcats: boolean): Report | null {
  const { reportColorDeadZone, reportColorSevereZScore } = stats.settings
  const dead = reportColorDeadZone * 100 // setting is in dollars
  const dev = (amount: number, a: Agg) => getDeviation(amount, a.mean, a.sd, dead, reportColorSevereZScore)

  // ---- per-period items, newest first ----
  const periodOrder: (string | number)[] = []
  const byPeriod = new Map<string | number, Item[]>()
  const push = (p: string | number, item: Item) => {
    if (!byPeriod.has(p)) {
      byPeriod.set(p, [])
      periodOrder.push(p)
    }
    byPeriod.get(p)!.push(item)
  }
  if (isYearly) {
    if (subcats) for (const z of stats.subcatYearStats) push(z.year, { catName: z.subcategory.catName, subcatName: z.subcategory.subcatName, sum: z.sumAmount, ext: z.extrapolatedAmount })
    else for (const z of stats.catYearStats) push(z.year, { catName: z.catName, sum: z.sumAmount, ext: z.extrapolatedAmount })
  } else {
    if (subcats) for (const z of stats.subcatMonthStats) push(z.month, { catName: z.subcategory.catName, subcatName: z.subcategory.subcatName, sum: z.sumAmount, ext: z.sumAmount })
    else for (const z of stats.catMonthStats) push(z.month, { catName: z.catName, sum: z.sumAmount, ext: z.sumAmount })
  }
  if (!periodOrder.length) return null

  // ---- per-column aggregates ----
  const monthAgg = (i: { sumAmount: number; trxnCount: number; monthCount: number; monthSD?: number }): Agg => ({
    sum: i.sumAmount, trxnCount: i.trxnCount, periods: i.monthCount, mean: i.sumAmount / i.monthCount, sd: i.monthSD,
  })
  const yearAgg = (i: { sumAmount: number; trxnCount: number; yearCount: number; extrapolatedAmount: number; extrapolatedSD?: number }): Agg => ({
    sum: i.sumAmount, trxnCount: i.trxnCount, periods: i.yearCount, mean: i.extrapolatedAmount / i.yearCount, sd: i.extrapolatedSD,
  })
  type Keyed = { catName: string; subcatName?: string; agg: Agg }
  let keyed: Keyed[]
  let totalAgg: Agg
  let expenseAgg: Agg
  if (isYearly) {
    keyed = subcats
      ? stats.getSubcatStatsYearlyInfo().map((z) => ({ catName: z.subcategory.catName, subcatName: z.subcategory.subcatName, agg: yearAgg(z) }))
      : stats.getCatStatsYearlyInfo().map((z) => ({ catName: z.catName, agg: yearAgg(z) }))
    totalAgg = yearAgg(stats.getTotalStatYearlyInfo())
    expenseAgg = yearAgg(stats.getTotalStatYearlyInfo(true))
  } else {
    keyed = subcats
      ? stats.getRecentSubcatStatsMonthlyInfo().map((z) => ({ catName: z.subcategory.catName, subcatName: z.subcategory.subcatName, agg: monthAgg(z) }))
      : stats.getRecentCatStatsMonthlyInfo().map((z) => ({ catName: z.catName, agg: monthAgg(z) }))
    totalAgg = monthAgg(stats.getRecentTotalStatMonthlyInfo())
    expenseAgg = monthAgg(stats.getRecentTotalStatMonthlyInfo(true))
  }

  const headerRows = subcats
    ? subcategoryHeaders(keyed.map((k) => ({ catName: k.catName, subcatName: k.subcatName! })))
    : categoryHeaders(keyed.map((k) => k.catName))
  const columns = headersToColumns(headerRows)
  const aggOf = (c: ReportColumn): Agg =>
    c.special === 'Total' ? totalAgg : c.special === 'Expenses' ? expenseAgg : keyed.find((k) => k.catName === c.catName && k.subcatName === c.subcatName)!.agg

  const rows: ReportRow[] = periodOrder.map((date) => {
    const items = byPeriod.get(date)!
    let extrapolated = false
    const cells = columns.map((c): ReportCell => {
      const agg = aggOf(c)
      if (c.special === 'Total') {
        const amount = sum(items.map((z) => z.sum))
        const ext = sum(items.map((z) => z.ext))
        extrapolated = amount !== ext
        return { amount, deviation: dev(ext, agg) }
      }
      if (c.special === 'Expenses') {
        const exp = items.filter((z) => z.catName !== 'income')
        return { amount: sum(exp.map((z) => z.sum)), deviation: dev(sum(exp.map((z) => z.ext)), agg) }
      }
      const item = items.find((z) => z.catName === c.catName && z.subcatName === c.subcatName)
      return item ? { amount: item.sum, deviation: dev(item.ext, agg) } : { amount: 0, deviation: 0 }
    })
    return { date, cells, extrapolated }
  })

  return { headerRows, rows, columns, columnSummaries: columns.map((c) => summary(aggOf(c))) }
}

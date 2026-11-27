import type { ResolvedTransaction, Subcategory } from './categories'
import { DEFAULT_SETTINGS, type Settings } from './settings'

/** Month key "YYYY-MM" (sortable). Amounts are integer cents. */
export type Stat = { trxnCount: number; sumAmount: number; sd?: number }
export type MonthlyInfo = { monthCount: number; monthSD?: number }
export type YearlyInfo = { yearCount: number; yearSD?: number; extrapolatedAmount: number; extrapolatedSD?: number }

export type CatMonthStat = Stat & { month: string; catName: string }
export type SubcatMonthStat = Stat & { month: string; subcategory: Subcategory }
export type CatYearStat = Stat & { year: number; extrapolatedAmount: number; monthCount: number; catName: string }
export type SubcatYearStat = Stat & { year: number; extrapolatedAmount: number; monthCount: number; subcategory: Subcategory }

export type CatStatMonthlyInfo = Stat & MonthlyInfo & { catName: string }
export type SubcatStatMonthlyInfo = Stat & MonthlyInfo & { subcategory: Subcategory }
export type CatStatYearlyInfo = Stat & YearlyInfo & { catName: string }
export type SubcatStatYearlyInfo = Stat & YearlyInfo & { subcategory: Subcategory }
export type TotalStatMonthlyInfo = Stat & MonthlyInfo
export type TotalStatYearlyInfo = Stat & YearlyInfo

// ---------- helpers ----------

type Group<T, K> = { key: K; items: T[] }

/** Insertion-ordered grouping keyed by a string id. */
export function groupBy<T, K>(items: T[], keyOf: (t: T) => K, idOf: (k: K) => string): Group<T, K>[] {
  const map = new Map<string, Group<T, K>>()
  for (const item of items) {
    const key = keyOf(item)
    const id = idOf(key)
    const g = map.get(id)
    if (g) g.items.push(item)
    else map.set(id, { key, items: [item] })
  }
  return [...map.values()]
}

const subId = (s: Subcategory) => `${s.catName}\u0000${s.subcatName}`

export const sum = (nums: number[]) => nums.reduce((a, b) => a + b, 0)

export function getSD(nums: number[], total?: number): number | undefined {
  if (!nums.length) return undefined
  const mean = (total ?? sum(nums)) / nums.length
  return Math.sqrt(sum(nums.map((x) => (x - mean) ** 2)) / nums.length)
}

type Set = { n: number; sum: number; sd?: number }

export function getCombinedSet(sets: Set[]): Set {
  sets = sets.filter((z) => z.n > 0)
  if (!sets.length) return { n: 0, sum: 0 }
  if (sets.length === 1) return { ...sets[0] }
  const n = sum(sets.map((z) => z.n))
  const total = sum(sets.map((z) => z.sum))
  const mean = total / n
  const weightedVariance = sum(sets.map((z) => (z.sd == null ? 0 : z.n * z.sd * z.sd))) / n
  const weightedDev = sum(sets.map((z) => z.n * (z.sum / z.n - mean) ** 2)) / n
  return { n, sum: total, sd: Math.sqrt(weightedVariance + weightedDev) }
}

function combinedStat(stats: Stat[]): Stat {
  const c = getCombinedSet(stats.map((z) => ({ n: z.trxnCount, sum: z.sumAmount, sd: z.sd })))
  return { trxnCount: c.n, sumAmount: c.sum, sd: c.sd }
}

function getStat(amounts: number[]): Stat {
  if (!amounts.length) return { trxnCount: 0, sumAmount: 0 }
  if (amounts.length === 1) return { trxnCount: 1, sumAmount: amounts[0] }
  const total = sum(amounts)
  return { trxnCount: amounts.length, sumAmount: total, sd: getSD(amounts, total) }
}

export const monthOf = (date: string) => date.slice(0, 7)
const monthIndex = (key: string) => +key.slice(0, 4) * 12 + (+key.slice(5, 7) - 1)
const keyOfIndex = (i: number) => `${String(Math.floor(i / 12)).padStart(4, '0')}-${String((i % 12) + 1).padStart(2, '0')}`
export const addMonths = (key: string, n: number) => keyOfIndex(monthIndex(key) + n)

/** Stable sort, descending. */
function sortByDesc<T>(items: T[], sel: (t: T) => number) {
  items.sort((a, b) => sel(b) - sel(a))
}

const catRank = (catName: string) => (catName === 'other' ? -1 : catName === 'income' ? -2 : 0)

// ---------- computation ----------

/** Drops the newest month when it doesn't have `requiredDaysForLatestMonth` days yet. Input sorted newest first. */
function filterOutNewTransactions(trxns: ResolvedTransaction[], settings: Settings): ResolvedTransaction[] {
  if (!trxns.length) return []
  if (+trxns[0].date.slice(8, 10) < settings.requiredDaysForLatestMonth) {
    const cutoff = monthOf(trxns[0].date) + '-01'
    return trxns.filter((t) => t.date < cutoff)
  }
  return trxns
}

function monthsInRange(newest: string, oldest: string): string[] {
  const out: string[] = []
  for (let i = monthIndex(newest); i >= monthIndex(oldest); i--) out.push(keyOfIndex(i))
  return out
}

function sortedNewestFirst(trxns: ResolvedTransaction[]) {
  return [...trxns].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

function createMonthStats(allTrxns: ResolvedTransaction[], settings: Settings, filterToRecent: boolean) {
  let trxns = sortedNewestFirst(allTrxns).filter((t) => t.catName !== 'hidden') // hidden never reaches stats
  // legacy checks the newest transaction *including* hidden ones when deciding the latest month is too new
  if (filterToRecent) {
    const sortedAll = sortedNewestFirst(allTrxns)
    const kept = filterOutNewTransactions(sortedAll, settings)
    const keptIds = new Set(kept.map((t) => t.id))
    trxns = trxns.filter((t) => keptIds.has(t.id))
  }
  if (!trxns.length) return { catMonthStats: [] as CatMonthStat[], subcatMonthStats: [] as SubcatMonthStat[] }

  const months = monthsInRange(monthOf(trxns[0].date), monthOf(trxns[trxns.length - 1].date))
  const bySubcat = groupBy(trxns, (t) => ({ catName: t.catName, subcatName: t.subcatName }), subId)
  let subcatMonthStats: SubcatMonthStat[] = []
  const perSubcat = bySubcat.map((g) => ({
    subcategory: g.key,
    byMonth: new Map(groupBy(g.items, (t) => monthOf(t.date), String).map((m) => [m.key, m.items])),
  }))
  for (const month of months) {
    for (const s of perSubcat) {
      subcatMonthStats.push({
        month,
        subcategory: s.subcategory,
        ...getStat((s.byMonth.get(month) ?? []).map((t) => t.amount)),
      })
    }
  }
  // subcats with no transactions are never created above, so no zero-filter needed

  let catMonthStats: CatMonthStat[] = []
  for (const g of groupBy(subcatMonthStats, (z) => ({ catName: z.subcategory.catName, month: z.month }), (k) => k.catName + '\u0000' + k.month)) {
    catMonthStats.push({ month: g.key.month, catName: g.key.catName, ...combinedStat(g.items) })
  }

  const cutoff = addMonths(catMonthStats[0].month, -settings.recentMonthCount)
  const recentCat = new Map<string, number>()
  for (const z of catMonthStats) if (z.month >= cutoff) recentCat.set(z.catName, (recentCat.get(z.catName) ?? 0) + z.sumAmount)
  const recentSub = new Map<string, number>()
  for (const z of subcatMonthStats) if (z.month >= cutoff) recentSub.set(subId(z.subcategory), (recentSub.get(subId(z.subcategory)) ?? 0) + z.sumAmount)

  // multiple stable sorts == OrderBy().ThenBy(); last sort has highest priority
  sortByDesc(catMonthStats, (z) => recentCat.get(z.catName) ?? 0)
  sortByDesc(catMonthStats, (z) => catRank(z.catName))
  sortByDesc(catMonthStats, (z) => monthIndex(z.month))

  sortByDesc(subcatMonthStats, (z) => recentSub.get(subId(z.subcategory)) ?? 0)
  sortByDesc(subcatMonthStats, (z) => recentCat.get(z.subcategory.catName) ?? 0)
  sortByDesc(subcatMonthStats, (z) => catRank(z.subcategory.catName))
  sortByDesc(subcatMonthStats, (z) => monthIndex(z.month))
  return { catMonthStats, subcatMonthStats }
}

function createYearStats(trxns: ResolvedTransaction[], settings: Settings) {
  // unfiltered by requiredDaysForLatestMonth, for accuracy
  const subcatMonthStats = createMonthStats(trxns, settings, false).subcatMonthStats
  const subcatYearStats: SubcatYearStat[] = []
  for (const g of groupBy(subcatMonthStats, (z) => ({ subcategory: z.subcategory, year: +z.month.slice(0, 4) }), (k) => subId(k.subcategory) + k.year)) {
    const stat = combinedStat(g.items)
    subcatYearStats.push({
      year: g.key.year,
      extrapolatedAmount: (stat.sumAmount * 12) / g.items.length,
      monthCount: g.items.length,
      subcategory: g.key.subcategory,
      ...stat,
    })
  }
  const catYearStats: CatYearStat[] = []
  for (const g of groupBy(subcatYearStats, (z) => ({ catName: z.subcategory.catName, year: z.year }), (k) => k.catName + '\u0000' + k.year)) {
    const stat = combinedStat(g.items)
    const monthCount = g.items[0].monthCount
    catYearStats.push({
      year: g.key.year,
      extrapolatedAmount: (stat.sumAmount * 12) / monthCount,
      monthCount,
      catName: g.key.catName,
      ...stat,
    })
  }
  return { catYearStats, subcatYearStats }
}

export function createStats(transactions: ResolvedTransaction[], settingsIn: Partial<Settings> = {}) {
  const settings: Settings = { ...DEFAULT_SETTINGS, ...settingsIn }
  const { catMonthStats, subcatMonthStats } = createMonthStats(transactions, settings, true)
  const { catYearStats, subcatYearStats } = createYearStats(transactions, settings)

  const currentMonth = catMonthStats[0]?.month as string | undefined
  const currentYear = catYearStats[0]?.year as number | undefined
  const recentCutoff = currentMonth ? addMonths(currentMonth, -Math.max(0, settings.recentMonthCount - 1)) : undefined

  function inRange<T extends { month: string }>(stats: T[], recent: string, oldest?: string) {
    const old = oldest ?? recent
    return stats.filter((z) => z.month <= recent && z.month >= old)
  }

  function getCatStatsMonthlyInfo(recent: string, oldest?: string): CatStatMonthlyInfo[] {
    return groupBy(inRange(catMonthStats, recent, oldest), (z) => z.catName, String).map((g) => ({
      catName: g.key,
      monthCount: g.items.length,
      monthSD: getSD(g.items.map((z) => z.sumAmount)),
      ...combinedStat(g.items),
    }))
  }
  function getSubcatStatsMonthlyInfo(recent: string, oldest?: string): SubcatStatMonthlyInfo[] {
    return groupBy(inRange(subcatMonthStats, recent, oldest), (z) => z.subcategory, subId).map((g) => ({
      subcategory: g.key,
      monthCount: g.items.length,
      monthSD: getSD(g.items.map((z) => z.sumAmount)),
      ...combinedStat(g.items),
    }))
  }
  function getTotalStatMonthlyInfo(recent: string, oldest?: string, excludeIncome = false): TotalStatMonthlyInfo {
    let cats = getCatStatsMonthlyInfo(recent, oldest)
    if (excludeIncome) cats = cats.filter((z) => z.catName !== 'income')
    const monthly = getCombinedSet(cats.map((z) => ({ n: z.monthCount, sum: z.sumAmount, sd: z.monthSD })))
    return { monthCount: cats.length ? cats[0].monthCount : 0, monthSD: monthly.sd, ...combinedStat(cats) }
  }
  function getRecentTotalStatMonthlyInfo(excludeIncome = false): TotalStatMonthlyInfo {
    if (!currentMonth) return { monthCount: 0, trxnCount: 0, sumAmount: 0 }
    return getTotalStatMonthlyInfo(currentMonth, recentCutoff, excludeIncome)
  }

  function yearlyInfo<T extends Stat & { extrapolatedAmount: number }>(items: T[]) {
    const ext = items.map((z) => z.extrapolatedAmount)
    const extSum = sum(ext)
    return {
      yearCount: items.length,
      yearSD: getSD(items.map((z) => z.sumAmount)),
      extrapolatedAmount: extSum,
      extrapolatedSD: getSD(ext, extSum),
      ...combinedStat(items),
    }
  }
  function getCatStatsYearlyInfo(): CatStatYearlyInfo[] {
    return groupBy(catYearStats, (z) => z.catName, String).map((g) => ({ catName: g.key, ...yearlyInfo(g.items) }))
  }
  function getSubcatStatsYearlyInfo(): SubcatStatYearlyInfo[] {
    return groupBy(subcatYearStats, (z) => z.subcategory, subId).map((g) => ({ subcategory: g.key, ...yearlyInfo(g.items) }))
  }
  function getTotalStatYearlyInfo(excludeIncome = false): TotalStatYearlyInfo {
    let cats = getCatStatsYearlyInfo()
    if (excludeIncome) cats = cats.filter((z) => z.catName !== 'income')
    const yearly = getCombinedSet(cats.map((z) => ({ n: z.yearCount, sum: z.sumAmount, sd: z.yearSD })))
    const ext = getCombinedSet(cats.map((z) => ({ n: z.yearCount, sum: z.extrapolatedAmount, sd: z.extrapolatedSD })))
    return {
      yearCount: cats.length ? cats[0].yearCount : 0,
      yearSD: yearly.sd,
      extrapolatedAmount: ext.sum,
      extrapolatedSD: ext.sd,
      ...combinedStat(cats),
    }
  }

  return {
    settings,
    catMonthStats,
    subcatMonthStats,
    catYearStats,
    subcatYearStats,
    currentMonth,
    currentYear,
    recentCutoff,
    getCatStatsMonthlyInfo,
    getSubcatStatsMonthlyInfo,
    getTotalStatMonthlyInfo,
    getRecentTotalStatMonthlyInfo,
    getRecentCatStatsMonthlyInfo: () => (currentMonth ? getCatStatsMonthlyInfo(currentMonth, recentCutoff) : []),
    getRecentSubcatStatsMonthlyInfo: () => (currentMonth ? getSubcatStatsMonthlyInfo(currentMonth, recentCutoff) : []),
    getCatStatsYearlyInfo,
    getSubcatStatsYearlyInfo,
    getTotalStatYearlyInfo,
  }
}

export type Stats = ReturnType<typeof createStats>

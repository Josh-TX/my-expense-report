import type { Stats } from './stats'
import { sum } from './stats'
import { theme, type ColorSet } from './theme'

export type DonutItem = {
  amount: number
  label: string
  catName: string
  subcatName?: string
  colorSet: ColorSet
  movedToOther?: boolean
  containsMoveToOtherCatNames?: string[]
}
export type DonutRing = { items: DonutItem[] }
/** rings[0] = categories, rings[1] = subcategories */
export type DonutData = { isYearly: boolean; date: string | number; outerRings: DonutRing[]; innerRings: DonutRing[] }

export type BarCategoryItem = { label: string; catName: string; subcatName?: string; amount: number; colorSet: ColorSet }
export type BarDateItem = { date: string | number; items: BarCategoryItem[] }
export type BarData = { isYearly: boolean; items: BarDateItem[] }

/** First `maxGraphCategories` non-other/income categories (recent order) get palette colors. */
export function categoryColors(stats: Stats) {
  const max = stats.settings.maxGraphCategories
  const names = stats.getRecentCatStatsMonthlyInfo().map((z) => z.catName).filter((z) => z !== 'other' && z !== 'income').slice(0, max)
  const map = new Map<string, ColorSet>([['income', theme.incomeColorSet]])
  names.forEach((n, i) => map.set(n, theme.colorSets[i % theme.colorSets.length]))
  return (catName: string): ColorSet => map.get(catName) ?? theme.otherColorSet
}


/** Shared donut builder. `ref*` are the long-run averages (inner ring); `cur*` the selected period (outer ring). */
function buildDonut(
  isYearly: boolean,
  date: string | number,
  cats: { name: string; ref: number; cur: number }[],
  subs: { cat: string; name: string; ref: number; cur: number }[],
  stats: Stats,
): DonutData {
  const inner = [[], []] as DonutItem[][]
  const outer = [[], []] as DonutItem[][]
  cats.forEach((c, i) => {
    const colorSet = c.name === 'other' ? theme.otherColorSet : theme.colorSets[i % theme.colorSets.length]
    inner[0].push({ label: c.name, catName: c.name, amount: 0, colorSet })
    outer[0].push({ label: c.name, catName: c.name, amount: 0, colorSet })
    for (const s of subs.filter((z) => z.cat === c.name)) {
      inner[1].push({ label: s.name, catName: c.name, subcatName: s.name, amount: Math.max(0, s.ref), colorSet })
      outer[1].push({ label: s.name, catName: c.name, subcatName: s.name, amount: Math.max(0, s.cur), colorSet })
    }
  })
  // negative subcats are clamped to 0, so categories are re-summed from them to stay aligned
  for (const ring of [inner, outer]) {
    ring[0].forEach((c) => (c.amount = sum(ring[1].filter((z) => z.catName === c.catName).map((z) => z.amount))))
  }
  const out: DonutData = {
    isYearly,
    date,
    outerRings: [{ items: outer[0] }, { items: outer[1] }],
    innerRings: [{ items: inner[0] }, { items: inner[1] }],
  }
  moveExcessCategoriesToOther(out, stats.settings.maxGraphCategories)
  return out
}

export function getMonthlyDonutData(stats: Stats, month?: string): DonutData | null {
  month ??= stats.currentMonth
  if (!month) return null
  const curCats = stats.getCatStatsMonthlyInfo(month).filter((z) => z.catName !== 'income')
  const recCats = stats.getRecentCatStatsMonthlyInfo().filter((z) => z.catName !== 'income')
  const curSubs = stats.getSubcatStatsMonthlyInfo(month).filter((z) => z.subcategory.catName !== 'income')
  const recSubs = stats.getRecentSubcatStatsMonthlyInfo().filter((z) => z.subcategory.catName !== 'income')
  return buildDonut(
    false,
    month,
    recCats.map((c) => ({ name: c.catName, ref: c.sumAmount / c.monthCount, cur: curCats.find((z) => z.catName === c.catName)?.sumAmount ?? 0 })),
    recSubs.map((s) => ({
      cat: s.subcategory.catName,
      name: s.subcategory.subcatName,
      ref: s.sumAmount / s.monthCount,
      cur: curSubs.find((z) => z.subcategory.catName === s.subcategory.catName && z.subcategory.subcatName === s.subcategory.subcatName)?.sumAmount ?? 0,
    })),
    stats,
  )
}

export function getYearlyDonutData(stats: Stats, year?: number): DonutData | null {
  year ??= stats.currentYear
  if (year == null) return null
  const curCats = stats.catYearStats.filter((z) => z.year === year && z.catName !== 'income')
  const totCats = stats.getCatStatsYearlyInfo().filter((z) => z.catName !== 'income')
  const curSubs = stats.subcatYearStats.filter((z) => z.year === year && z.subcategory.catName !== 'income')
  const totSubs = stats.getSubcatStatsYearlyInfo().filter((z) => z.subcategory.catName !== 'income')
  return buildDonut(
    true,
    year,
    totCats.map((c) => ({ name: c.catName, ref: c.sumAmount / c.yearCount, cur: curCats.find((z) => z.catName === c.catName)?.sumAmount ?? 0 })),
    totSubs.map((s) => ({
      cat: s.subcategory.catName,
      name: s.subcategory.subcatName,
      ref: s.sumAmount / s.yearCount,
      cur: curSubs.find((z) => z.subcategory.catName === s.subcategory.catName && z.subcategory.subcatName === s.subcategory.subcatName)?.sumAmount ?? 0,
    })),
    stats,
  )
}

function moveExcessCategoriesToOther(d: DonutData, max: number) {
  for (const rings of [d.innerRings, d.outerRings]) {
    const nonOtherCats = rings[0].items.filter((z) => z.catName !== 'other')
    if (nonOtherCats.length <= max) continue
    const nonOtherSubs = rings[1].items.filter((z) => z.catName !== 'other')
    let otherCat = rings[0].items.find((z) => z.catName === 'other')
    const otherSubs = rings[1].items.filter((z) => z.catName === 'other')
    const removed: string[] = []
    for (let i = max; i < nonOtherCats.length; i++) {
      nonOtherCats[i].colorSet = theme.otherColorSet
      otherSubs.push({ ...nonOtherCats[i], movedToOther: true })
      removed.push(nonOtherCats[i].catName)
    }
    const moved = otherSubs.filter((z) => z.movedToOther).map((z) => z.catName)
    if (!otherCat) {
      otherCat = { label: 'other', catName: 'other', amount: 0, colorSet: theme.otherColorSet }
    }
    otherCat.amount = sum(otherSubs.map((z) => z.amount))
    otherCat.containsMoveToOtherCatNames = moved
    rings[0].items = [...nonOtherCats.slice(0, max), otherCat]
    rings[1].items = [...nonOtherSubs.filter((z) => !removed.includes(z.catName)), ...otherSubs]
  }
}

type AnyStat = { sumAmount: number; month?: string; year?: number; catName?: string; subcategory?: { catName: string; subcatName: string } }

function buildBar(stats: Stats, all: AnyStat[], isYearly: boolean, catName?: string, subcatName?: string): BarData | undefined {
  if (!all.length) return
  const color = categoryColors(stats)
  const max = stats.settings.maxGraphCategories
  const order: (string | number)[] = []
  const byDate = new Map<string | number, AnyStat[]>()
  for (const s of all) {
    const d = (isYearly ? s.year : s.month)!
    if (!byDate.has(d)) {
      byDate.set(d, [])
      order.push(d)
    }
    byDate.get(d)!.push(s)
  }
  const dateItems: BarDateItem[] = order.map((date) => {
    let items: BarCategoryItem[] = byDate.get(date)!.map((s) => {
      const c = s.subcategory ? s.subcategory.catName : s.catName!
      const sc = s.subcategory?.subcatName
      return {
        label: sc ?? c,
        catName: c,
        subcatName: sc,
        amount: catName != null ? s.sumAmount : Math.max(0, s.sumAmount), // single category: negatives are fine
        colorSet: color(c),
      }
    })
    const nonOther = items.filter((z) => z.catName !== 'other')
    if (nonOther.length > max) {
      const otherAmount = sum(nonOther.slice(max).concat(items.filter((z) => z.catName === 'other')).map((z) => z.amount))
      items = [...nonOther.slice(0, max), { label: 'other', catName: 'other', amount: Math.max(0, otherAmount), colorSet: color('other') }]
    }
    return { date, items }
  })
  if (dateItems.every((d) => d.items.every((z) => z.amount <= 0))) dateItems.forEach((d) => d.items.forEach((z) => (z.amount = -z.amount)))
  dateItems.reverse() // stats are newest first; chart wants newest on the right
  return { isYearly, items: dateItems }
}

export function getMonthlyBarData(stats: Stats, catName?: string, subcatName?: string, showSubcategories = false) {
  const useSub = (catName && subcatName) || showSubcategories
  const all: AnyStat[] = useSub
    ? stats.subcatMonthStats.filter((z) => (z.subcategory.catName !== 'income' || catName === 'income') && (!catName || z.subcategory.catName === catName) && (!subcatName || z.subcategory.subcatName === subcatName))
    : stats.catMonthStats.filter((z) => (z.catName !== 'income' || catName === 'income') && (!catName || z.catName === catName))
  return buildBar(stats, all, false, catName, subcatName)
}

export function getYearlyBarData(stats: Stats, catName?: string, subcatName?: string, showSubcategories = false) {
  const useSub = (catName && subcatName) || showSubcategories
  const all: AnyStat[] = useSub
    ? stats.subcatYearStats.filter((z) => (!catName || z.subcategory.catName === catName) && (!subcatName || z.subcategory.subcatName === subcatName))
    : stats.catYearStats.filter((z) => !catName || z.catName === catName)
  return buildBar(stats, all, true, catName, subcatName)
}

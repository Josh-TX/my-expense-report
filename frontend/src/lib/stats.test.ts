import { describe, expect, it } from 'vitest'
import type { ResolvedTransaction } from './categories'
import { createStats } from './stats'
import { getMonthlyBarData, getMonthlyDonutData, getYearlyDonutData } from './chartData'

let id = 0
const t = (date: string, amount: number, catName: string, subcatName = 'x'): ResolvedTransaction => ({
  id: ++id, date, name: 'n', amount, importDate: '', importFrom: '', catName, subcatName, catSource: '', hasManualCategory: false,
})

const data = [
  t('2024-01-10', 1000, 'food'), t('2024-01-12', 500, 'food', 'y'), t('2024-01-20', 300, 'fun'),
  t('2024-02-05', 2000, 'food'), t('2024-02-06', 100, 'hidden', 'hidden'), t('2024-02-26', 400, 'fun'),
  t('2024-03-02', 999, 'food'), // latest month too new (<25) -> dropped
]

describe('stats', () => {
  const s = createStats(data)
  it('drops too-new latest month and hidden', () => {
    expect(s.currentMonth).toBe('2024-02')
    expect(s.catMonthStats.some((z) => z.catName === 'hidden')).toBe(false)
    expect(s.catMonthStats.map((z) => z.month)).toEqual(['2024-02', '2024-02', '2024-01', '2024-01'])
  })
  it('sorts cats by recent total', () => {
    expect(s.catMonthStats[0]).toMatchObject({ catName: 'food', sumAmount: 2000 })
  })
  it('monthly info', () => {
    const food = s.getRecentCatStatsMonthlyInfo().find((z) => z.catName === 'food')!
    expect(food).toMatchObject({ monthCount: 2, sumAmount: 3500, trxnCount: 3 })
  })
  it('yearly extrapolates', () => {
    const y = s.catYearStats.find((z) => z.catName === 'fun')!
    expect(y.extrapolatedAmount).toBe((700 * 12) / 3) // yearly stats include the too-new month (legacy behavior)
  })
  it('charts build', () => {
    const d = getMonthlyDonutData(s)!
    expect(d.outerRings[0].items.map((z) => z.catName)).toEqual(['food', 'fun'])
    expect(d.outerRings[0].items[0].amount).toBe(2000)
    expect(getYearlyDonutData(s)!.innerRings[1].items.length).toBe(3)
    expect(getMonthlyBarData(s)!.items.map((z) => z.date)).toEqual(['2024-01', '2024-02'])
  })
})

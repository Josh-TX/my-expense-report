import { describe, expect, it } from 'vitest'
import type { ResolvedTransaction } from './categories'
import { buildReport } from './report'
import { createStats } from './stats'

let id = 0
const t = (date: string, amount: number, catName: string, subcatName = 'x'): ResolvedTransaction => ({
  id: ++id, date, name: 'n', amount, importDate: '', importFrom: '', catName, subcatName, catSource: '', hasManualCategory: false,
})
const data = [
  t('2024-01-10', 1000, 'food'), t('2024-01-12', 500, 'fun'), t('2024-01-15', -5000, 'income'),
  t('2024-02-05', 2000, 'food'), t('2024-02-26', 400, 'fun'), t('2024-02-27', -5000, 'income'),
  t('2024-03-28', 3000, 'food'),
]

describe('report', () => {
  const s = createStats(data)
  it('monthly category report', () => {
    const r = buildReport(s, false, false)!
    expect(r.headerRows[0].map((h) => h.name)).toContain('sum expenses')
    expect(r.rows.map((z) => z.date)).toEqual(['2024-03', '2024-02', '2024-01'])
    const names = r.columns.map((c) => c.special ?? c.catName)
    const total = r.rows[1].cells[names.indexOf('Total')]
    expect(total.amount).toBe(2000 + 400 - 5000)
    expect(r.rows[1].cells[names.indexOf('Expenses')].amount).toBe(2400)
  })
  it('subcategory report has two header rows', () => {
    const r = buildReport(s, false, true)!
    expect(r.headerRows).toHaveLength(2)
    expect(r.columns.length).toBe(r.headerRows[1].length)
  })
  it('yearly flags incomplete years', () => {
    const r = buildReport(s, true, false)!
    expect(r.rows[0].date).toBe(2024)
    expect(r.rows[0].extrapolated).toBe(true) // only 3 months of data
  })
})

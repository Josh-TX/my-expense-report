import { describe, expect, it } from 'vitest'
import { buildSubcategories, doesRuleTextMatch, resolveTransactions, type Rule, type Transaction } from './categories'
import { dupKey } from './dedupe'
import { formatDate, parseDate } from './dates'
import { formatMoney, parseMoney } from './money'
import { parseTransactions, ParseError } from './parser'
import { cleanName, getBestSuggestion, getSuggestionStrings } from './suggest'

describe('money', () => {
  it('parses to cents', () => {
    expect(parseMoney('$1,234.56')).toBe(123456)
    expect(parseMoney('-12')).toBe(-1200)
    expect(parseMoney('3.5')).toBe(350)
    expect(parseMoney('0.07')).toBe(7)
    expect(parseMoney('abc')).toBeUndefined()
    expect(parseMoney('2024-01-02')).toBeUndefined()
  })
  it('formats', () => {
    expect(formatMoney(123456)).toBe('$1,234.56')
    expect(formatMoney(-5)).toBe('-$0.05')
  })
})

describe('dates', () => {
  it.each([
    ['2024-03-05', '2024-03-05'],
    ['2024-03-05T10:00:00Z', '2024-03-05'],
    ['3/5/2024', '2024-03-05'],
    ['3/5/24', '2024-03-05'],
    ['03-05-2024', '2024-03-05'],
    ['2024/3/5', '2024-03-05'],
    ['Mar 5, 2024', '2024-03-05'],
    ['5 March 2024', '2024-03-05'],
  ])('parses %s', (input, out) => expect(parseDate(input)).toBe(out))
  it('rejects junk and impossible dates', () => {
    expect(parseDate('681.01')).toBeUndefined()
    expect(parseDate('2/30/2024')).toBeUndefined()
    expect(parseDate('hello')).toBeUndefined()
  })
  it('formats', () => expect(formatDate('2024-03-05')).toBe('3/5/24'))
})

describe('rules', () => {
  const rules: Rule[] = [
    { id: 1, catName: 'food', subcatName: 'coffee', text: 'star' },
    { id: 2, catName: 'shopping', subcatName: 'online', text: 'amazon' },
    { id: 3, catName: 'food', subcatName: 'fast food', text: 'mcd' },
  ]
  const t = (id: number, name: string, amount: number, extra: Partial<Transaction> = {}): Transaction => ({
    id, date: '2024-01-01', name, amount, importDate: '2024-01-02T00:00:00Z', importFrom: 'x', ...extra,
  })
  it('matches case-insensitively', () => expect(doesRuleTextMatch({ name: 'STARBUCKS' }, 'star')).toBe(true))
  it('startsWith beats contains, manual beats rules, defaults by sign', () => {
    const out = resolveTransactions(
      [
        t(1, 'AMAZON STAR MARKET', 1000), // startsWith amazon (rule 2) wins over contains star (rule 1)
        t(2, 'My Mcd Lunch', 500), // contains
        t(3, 'Starbucks', 400, { manualSubcategory: { catName: 'hidden', subcatName: 'hidden' } }),
        t(4, 'mystery', 300),
        t(5, 'paycheck', -3000),
      ],
      rules,
    )
    expect(out.map((o) => `${o.catName}/${o.subcatName}`)).toEqual([
      'shopping/online', 'food/fast food', 'hidden/hidden', 'other/uncategorized', 'income/uncategorized',
    ])
    expect(out[2].hasManualCategory).toBe(true)
    expect(out[0].catSource).toBe('matched rule "amazon"')
  })
  it('builds subcategories with first-seen casing', () => {
    const subs = buildSubcategories(rules, [t(1, 'x', 1, { manualSubcategory: { catName: 'FOOD', subcatName: 'Brunch' } })])
    expect(subs.filter((s) => s.catName.toLowerCase() === 'food').map((s) => s.catName)).toEqual(['food', 'food', 'food'])
    expect(subs.length).toBe(3 + 3 + 1) // defaults + rules (3 unique) + brunch
  })
})

describe('dedupe', () => {
  it('ignores case and sign', () => expect(dupKey('2024-01-01', 'ABC', -500)).toBe(dupKey('2024-01-01', 'abc', 500)))
})

describe('suggestions', () => {
  it('produces growing prefixes', () => {
    expect(getSuggestionStrings('Chick-fil-A 1234 Main St')).toEqual(['Chick-fil-A', 'Chick-fil-A 1234', 'Chick-fil-A 1234 Main', 'Chick-fil-A 1234 Main St'])
  })
  it('cleans processor prefixes', () => {
    expect(cleanName('SQ *Joes Coffee')).toBe('Joes Coffee')
    expect(cleanName('SP Store')).toBe('Store')
  })
  it('prefers longer suggestion when added text is words', () => {
    const infos = [{ text: 'Taco' }, { text: 'Taco Bell' }, { text: 'Taco Bell 123' }]
    expect(getBestSuggestion(infos).text).toBe('Taco Bell')
  })
})

describe('parseTransactions', () => {
  it('detects columns with headers', () => {
    const g = parseTransactions(
      [
        ['Posted Date', 'Description', 'Amount', 'Balance'],
        ['3/5/2024', 'STARBUCKS #123', '-5.25', '100.00'],
        ['3/6/2024', 'AMAZON MKTPLACE', '-19.99', '80.01'],
        ['3/7/2024', 'PAYCHECK ACME CORP', '1,500.00', '1580.01'],
      ],
      'f.csv',
    )
    expect([g.dateColumnIndex, g.nameColumnIndex, g.amountColumnIndex]).toEqual([0, 1, 2])
    expect(g.rows[0]).toMatchObject({ date: '2024-03-05', name: 'STARBUCKS #123', amount: -525, invalidIndexes: [] })
    expect(g.rows[2].amount).toBe(150000)
  })
  it('detects columns without headers and flags invalid rows', () => {
    const g = parseTransactions(
      [
        ['2024-01-01', 'Walmart supercenter', '45.10'],
        ['2024-01-02', 'Shell oil gas station', '30.00'],
        ['not a date', 'Kroger fresh market', '12.00'],
        ['2024-01-04', '', '5.00'],
      ],
      'f.csv',
    )
    expect(g.headers).toBeNull()
    expect(g.rows[2].invalidIndexes).toEqual([0])
    expect(g.rows[3].invalidIndexes).toEqual([1])
  })
  it('reads category/subcategory columns', () => {
    const g = parseTransactions(
      [
        ['date', 'name', 'amount', 'category', 'subcategory'],
        ['2024-01-01', 'Walmart', '45.10', 'food', 'groceries'],
        ['2024-01-02', 'Shell', '30.00', '', ''],
      ],
      'f.csv',
    )
    expect(g.rows[0]).toMatchObject({ catName: 'food', subcatName: 'groceries' })
  })
  it('honors overrides and throws on conflicts', () => {
    const rows = [
      ['date', 'name', 'amount'],
      ['2024-01-01', 'Walmart', '45.10'],
    ]
    expect(() => parseTransactions(rows, 'f', { date: 1, name: 1 })).toThrow(ParseError)
  })
})

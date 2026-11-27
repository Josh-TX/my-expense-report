import { parseDate } from './dates'
import { parseMoney } from './money'

export type ColumnRole = 'name' | 'date' | 'amount'
export type ColumnOverrides = Partial<Record<ColumnRole, number>>

export type ParsedRow = {
  cells: string[]
  invalidIndexes: number[]
  /** Valid only when the corresponding column is not in invalidIndexes. Amount in cents (as in the file). */
  name: string
  date: string
  amount: number
  catName: string
  subcatName: string
}

export type ParsedGrid = {
  filename: string
  headers: string[] | null
  rows: ParsedRow[]
  nameColumnIndex: number
  amountColumnIndex: number
  dateColumnIndex: number
  catNameColumnIndex: number | undefined
  subcatNameColumnIndex: number | undefined
}

export class ParseError extends Error {}

type Cell = {
  kind: 'empty' | 'text' | 'date' | 'money'
  text: string
  date?: string
  money?: number
  letterCount: number
}

function makeCell(raw: string | undefined): Cell {
  const text = (raw ?? '').trim()
  if (!text) return { kind: 'empty', text: '', letterCount: 0 }
  const date = parseDate(text)
  const money = parseMoney(text)
  const letterCount = text.replace(/[^A-Za-z]/g, '').length
  // money wins over date when both could apply (e.g. "681.01")
  if (money !== undefined) return { kind: 'money', text, money, date, letterCount }
  if (date !== undefined) return { kind: 'date', text, date, letterCount }
  return { kind: 'text', text, letterCount }
}

type Metric = {
  dateCount: number
  moneyCount: number
  textCount: number
  textDistinctCount: number
  textAvgCharCount: number
  textLetterPercent: number
}

function getColumnMetrics(grid: Cell[][]): Metric[] {
  const metrics: Metric[] = []
  for (let col = 0; col < grid[0].length; col++) {
    const m: Metric = { dateCount: 0, moneyCount: 0, textCount: 0, textDistinctCount: 0, textAvgCharCount: 0, textLetterPercent: 0 }
    const seen = new Set<string>()
    let chars = 0
    let letters = 0
    for (const row of grid) {
      const cell = row[col]
      if (cell.kind === 'date') m.dateCount++
      else if (cell.kind === 'money') m.moneyCount++
      else if (cell.kind === 'text') {
        m.textCount++
        seen.add(cell.text)
        chars += cell.text.length
        letters += cell.letterCount
      }
    }
    m.textDistinctCount = seen.size
    m.textAvgCharCount = chars / grid.length
    m.textLetterPercent = chars ? (letters / chars) * 100 : 0
    metrics.push(m)
  }
  return metrics
}

type Indexes = { date: number; amount: number; name: number; catName?: number; subcatName?: number }

function argMax(scores: number[]): number {
  return scores.indexOf(Math.max(...scores))
}

function getColumnIndexes(rowCount: number, metrics: Metric[], headers: string[] | null, overrides: ColumnOverrides): Indexes {
  const amountScores: number[] = []
  const dateScores: number[] = []
  const nameScores: number[] = []
  let catNameIndex: number | undefined
  let subcatNameIndex: number | undefined
  // Scoring lets headers help without depending on them (some banks export without headers).
  for (let i = 0; i < metrics.length; i++) {
    amountScores.push(0)
    dateScores.push(0)
    nameScores.push(0)
    const h = headers?.[i]?.toLowerCase()
    if (h) {
      if (h === 'date') dateScores[i] += 10
      else if (h.includes('date')) dateScores[i] += 5
      if (h === 'amount') amountScores[i] += 10
      else if (h.includes('amount')) amountScores[i] += 5
      else if (h === 'debit') amountScores[i] += 2
      else if (h === 'balance') amountScores[i] -= 2
      if (h.includes('description')) nameScores[i] += 8
      else if (h.includes('name')) nameScores[i] += 5
      if (h === 'category') catNameIndex = i
      if (h === 'subcategory') subcatNameIndex = i
    }
    const m = metrics[i]
    amountScores[i] += 6 * (m.moneyCount / rowCount)
    dateScores[i] += 6 * (m.dateCount / rowCount)
    const textCountFactor = m.textCount / rowCount
    const letterPercentFactor = m.textLetterPercent > 0 ? m.textLetterPercent / 100 : 0
    const distinctFactor = m.textCount > 0 ? Math.pow(m.textDistinctCount / m.textCount, 1.5) : 0
    const c = m.textAvgCharCount
    const charLengthFactor = c > 30 ? 1.5 : c > 20 ? 1 : c > 10 ? 0.67 : 0.34
    nameScores[i] += 20 * textCountFactor * distinctFactor * letterPercentFactor * charLengthFactor * charLengthFactor
  }
  const idx: Indexes = {
    date: overrides.date ?? argMax(dateScores),
    amount: overrides.amount ?? argMax(amountScores),
    name: overrides.name ?? argMax(nameScores),
    // only use catName with subcatName and vice versa
    catName: subcatNameIndex != null ? catNameIndex : undefined,
    subcatName: catNameIndex != null ? subcatNameIndex : undefined,
  }
  if (idx.date === idx.amount || idx.date === idx.name || idx.amount === idx.name) {
    throw new ParseError('Could not identify which column is the name, date, and amount')
  }
  return idx
}

/** Parses CSV rows (already tokenized) into a validated grid. Throws ParseError if columns can't be told apart. */
export function parseTransactions(rows: string[][], filename: string, overrides: ColumnOverrides = {}): ParsedGrid {
  rows = rows.filter((r) => r.some((c) => c && c.trim()))
  if (!rows.length) throw new ParseError('The file has no rows')
  const width = rows.reduce((p, r) => Math.max(p, r.length), 0)
  let grid = rows.map((r) => Array.from({ length: width }, (_, j) => makeCell(r[j])))

  const isHeader = grid[0].every((c) => c.kind !== 'date' && c.kind !== 'money')
  const headers = isHeader ? grid[0].map((c) => c.text) : null
  if (isHeader) grid = grid.slice(1)
  if (!grid.length) throw new ParseError('The file has no transactions')
  // a trailing "totals"-style row with no date/amount
  const last = grid[grid.length - 1]
  if (grid.length > 3 && last.every((c) => c.kind !== 'date' && c.kind !== 'money')) grid = grid.slice(0, -1)

  const idx = getColumnIndexes(grid.length, getColumnMetrics(grid), headers, overrides)
  const parsedRows: ParsedRow[] = grid.map((row) => {
    const invalid: number[] = []
    const name = row[idx.name].text
    const date = row[idx.date].date
    const money = row[idx.amount].money
    if (!name) invalid.push(idx.name)
    if (money === undefined || money === 0) invalid.push(idx.amount)
    if (date === undefined) invalid.push(idx.date)
    return {
      cells: row.map((c) => c.text),
      invalidIndexes: invalid,
      name,
      date: date ?? '',
      amount: money ?? 0,
      catName: idx.catName != null ? row[idx.catName].text : '',
      subcatName: idx.subcatName != null ? row[idx.subcatName].text : '',
    }
  })
  return {
    filename,
    headers,
    rows: parsedRows,
    nameColumnIndex: idx.name,
    dateColumnIndex: idx.date,
    amountColumnIndex: idx.amount,
    catNameColumnIndex: idx.catName,
    subcatNameColumnIndex: idx.subcatName,
  }
}

import type { ResolvedTransaction } from './categories'

export type ColorSet = { border: string; background: string }

const PALETTE = ['#ff5271', '#51a3ff', '#50e991', '#9269ff', '#ff9b3e', '#0ac3c3', '#ff81f4', '#ffff35']

function toSet(hex: string, alpha = 0.25): ColorSet {
  const n = parseInt(hex.slice(1), 16)
  return { border: hex, background: `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})` }
}

const OTHER = toSet('#cccccc')
const INCOME = { border: '#072207', background: '#0e4a0e' }

/** Top 8 expense categories (by total) get palette colors; income is green; rest gray. */
export function buildColorMap(transactions: ResolvedTransaction[]): (catName: string) => ColorSet {
  const totals = new Map<string, number>()
  for (const t of transactions) {
    if (t.catName === 'income' || t.catName === 'other' || t.catName === 'hidden') continue
    totals.set(t.catName, (totals.get(t.catName) ?? 0) + Math.abs(t.amount))
  }
  const top = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, PALETTE.length)
  const map = new Map(top.map(([cat], i) => [cat, toSet(PALETTE[i])]))
  return (cat) => (cat === 'income' ? INCOME : map.get(cat) ?? OTHER)
}

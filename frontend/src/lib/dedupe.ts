import type { Transaction } from './categories'
import { addDays } from './dates'

/** Duplicate identity: same date, same name (case-insensitive), same absolute amount. */
export function dupKey(date: string, name: string, amount: number): string {
  return `${date}|${name.toLowerCase()}|${Math.abs(amount)}`
}

export function buildDupSet(transactions: Pick<Transaction, 'date' | 'name' | 'amount' | 'dateShift'>[]): Set<string> {
  return new Set(transactions.map((t) => dupKey(t.dateShift ? addDays(t.date, -t.dateShift) : t.date, t.name, t.amount)))
}

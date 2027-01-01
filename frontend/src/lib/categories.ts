export type Subcategory = { catName: string; subcatName: string }

export type Transaction = {
  id: number
  date: string
  name: string
  amount: number
  importDate: string
  dateShift?: number
  importFrom: string
  source?: 'plaid' | 'csv' | 'manual'
  manualSubcategory?: Subcategory | null
}

export type Rule = { id: number; catName: string; subcatName: string; text: string }

export type ResolvedTransaction = Omit<Transaction, 'manualSubcategory'> & {
  catName: string
  subcatName: string
  catSource: string
  hasManualCategory: boolean
}

export const DEFAULT_SUBCATEGORIES: Subcategory[] = [
  { catName: 'other', subcatName: 'uncategorized' },
  { catName: 'income', subcatName: 'uncategorized' },
  { catName: 'hidden', subcatName: 'hidden' },
]

export function isUncategorized(s: Subcategory): boolean {
  return s.subcatName === 'uncategorized' && (s.catName === 'other' || s.catName === 'income')
}

/** Case-insensitive match used by rules. `ruleText` is expected to be lowercase. */
export function doesRuleTextMatch(trxn: { name: string }, ruleText: string): boolean {
  return trxn.name.toLowerCase().includes(ruleText.toLowerCase())
}

/**
 * Manual category wins. Otherwise first rule (in order) whose text the name starts with,
 * else first rule whose text the name contains. Unmatched: negative = income, else other.
 */
export function resolveTransactions(transactions: Transaction[], rules: Rule[]): ResolvedTransaction[] {
  return transactions.map((t) => {
    const { manualSubcategory, ...rest } = t
    const lowerName = t.name.toLowerCase()
    let sub: Subcategory = { catName: t.amount < 0 ? 'income' : 'other', subcatName: 'uncategorized' }
    let catSource = ''
    if (manualSubcategory) {
      sub = manualSubcategory
      catSource = 'manual category'
    } else {
      const found =
        rules.find((r) => lowerName.startsWith(r.text.toLowerCase())) ??
        rules.find((r) => lowerName.includes(r.text.toLowerCase()))
      if (found) {
        sub = found
        catSource = `matched rule "${found.text}"`
      }
    }
    return { ...rest, catName: sub.catName, subcatName: sub.subcatName, catSource, hasManualCategory: !!manualSubcategory }
  })
}

/** All known subcategories: defaults + rules + manual categories, first-seen casing wins. */
export function buildSubcategories(rules: Rule[], transactions: Transaction[]): Subcategory[] {
  const out: Subcategory[] = []
  const add = (catName: string, subcatName: string) => {
    const lc = catName.toLowerCase()
    const ls = subcatName.toLowerCase()
    if (out.some((s) => s.catName.toLowerCase() === lc && s.subcatName.toLowerCase() === ls)) return
    const cat = out.find((s) => s.catName.toLowerCase() === lc)
    out.push({ catName: cat ? cat.catName : catName, subcatName })
  }
  DEFAULT_SUBCATEGORIES.forEach((s) => add(s.catName, s.subcatName))
  rules.forEach((r) => add(r.catName, r.subcatName))
  transactions.forEach((t) => t.manualSubcategory && add(t.manualSubcategory.catName, t.manualSubcategory.subcatName))
  return out
}

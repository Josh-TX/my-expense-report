import type { Rule, Subcategory, Transaction } from '../lib/categories'

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) {
    let msg = res.statusText
    try {
      msg = (await res.json()).error ?? msg
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, msg)
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
}

export type NewTransaction = {
  date: string
  name: string
  amount: number
  importFrom: string
  source: 'csv' | 'manual'
  manualSubcategory?: Subcategory | null
}
export type NewRule = { catName: string; subcatName: string; text: string }

export type PlaidItemView = {
  itemId: string
  institutionName: string
  totalPulled: number
  lastPulledAt: string
  lastError: string
  lastErrorAt: string
}
export type PlaidStatus = { hasSecret: boolean; items: PlaidItemView[] }
export type PlaidAddResult = { item: PlaidItemView; added: number; syncError?: string }
export type PlaidExport = { itemId: string; accessToken: string; institutionName: string }

export const api = {
  getPlaid: () => request<PlaidStatus>('GET', '/api/plaid'),
  setPlaidSecret: (secret: string) => request<void>('PUT', '/api/plaid/secret', { secret }),
  plaidLinkToken: () => request<{ linkToken: string }>('POST', '/api/plaid/link-token', {}),
  plaidAddItem: (publicToken: string, institutionName: string) =>
    request<PlaidAddResult>('POST', '/api/plaid/items', { publicToken, institutionName }),
  plaidImportItem: (item: PlaidExport) => request<PlaidAddResult>('POST', '/api/plaid/items/import', item),
  plaidExportItem: (itemId: string) => request<PlaidExport>('GET', `/api/plaid/items/${encodeURIComponent(itemId)}/export`),
  plaidDeleteItem: (itemId: string) => request<void>('DELETE', `/api/plaid/items/${encodeURIComponent(itemId)}`),

  listTransactions: () => request<Transaction[]>('GET', '/api/transactions'),
  addTransactions: (items: NewTransaction[]) => request<Transaction[]>('POST', '/api/transactions/bulk', items),
  deleteTransactions: (ids: number[]) => request<{ affected: number }>('POST', '/api/transactions/bulk-delete', { ids }),
  setManualCategory: (ids: number[], manualSubcategory: Subcategory | null) =>
    request<{ affected: number }>('POST', '/api/transactions/bulk-update-category', { ids, manualSubcategory }),
  setAmount: (ids: number[], amount: number) =>
    request<{ affected: number }>('POST', '/api/transactions/bulk-update-amount', { ids, amount }),
  shiftDates: (ids: number[], days: number) =>
    request<{ affected: number }>('POST', '/api/transactions/bulk-shift-date', { ids, days }),
  negateAmounts: (ids: number[]) =>
    request<{ affected: number }>('POST', '/api/transactions/bulk-update-amount', { ids, negate: true }),

  listRules: () => request<Rule[]>('GET', '/api/category-rules'),
  addRules: (rules: NewRule[], replace = false) => request<Rule[]>('POST', '/api/category-rules/bulk', { rules, replace }),
  updateRule: (id: number, rule: NewRule) => request<Rule>('PUT', `/api/category-rules/${id}`, rule),
  deleteRule: (id: number) => request<void>('DELETE', `/api/category-rules/${id}`),
  moveRule: (id: number, to: 'top' | 'bottom') => request<void>('POST', `/api/category-rules/${id}/move`, { to }),

  getSettings: () => request<Record<string, unknown>>('GET', '/api/settings'),
  putSettings: (s: Record<string, unknown>) => request<Record<string, unknown>>('PUT', '/api/settings', s),
}

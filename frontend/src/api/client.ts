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
  manualSubcategory?: Subcategory | null
}
export type NewRule = { catName: string; subcatName: string; text: string }

export const api = {
  listTransactions: () => request<Transaction[]>('GET', '/api/transactions'),
  addTransactions: (items: NewTransaction[]) => request<Transaction[]>('POST', '/api/transactions/bulk', items),
  deleteTransactions: (ids: number[]) => request<{ affected: number }>('POST', '/api/transactions/bulk-delete', { ids }),
  setManualCategory: (ids: number[], manualSubcategory: Subcategory | null) =>
    request<{ affected: number }>('POST', '/api/transactions/bulk-update-category', { ids, manualSubcategory }),
  setAmount: (ids: number[], amount: number) =>
    request<{ affected: number }>('POST', '/api/transactions/bulk-update-amount', { ids, amount }),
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

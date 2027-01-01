import { computed, ref } from 'vue'
import { api, type NewRule, type NewTransaction, type PlaidItemView } from '../api/client'
import {
  buildSubcategories, isUncategorized, resolveTransactions,
  type ResolvedTransaction, type Rule, type Subcategory, type Transaction,
} from '../lib/categories'
import { buildColorMap } from '../lib/colors'
import { DEFAULT_SETTINGS, type PlaidSettings, type Settings } from '../lib/settings'
import { createStats } from '../lib/stats'
import { buildDupSet } from '../lib/dedupe'
import { toast } from './toast'

const rawTransactions = ref<Transaction[]>([])
export const rules = ref<Rule[]>([])
export const settings = ref<Settings & PlaidSettings>({ ...DEFAULT_SETTINGS })
export const loaded = ref(false)
export const loadError = ref('')

export const transactions = computed<ResolvedTransaction[]>(() => resolveTransactions(rawTransactions.value, rules.value))

export const subcategories = computed<Subcategory[]>(() => buildSubcategories(rules.value, rawTransactions.value))

export const uncategorizedCount = computed(() => transactions.value.filter(isUncategorized).length)

export const dupSet = computed(() => buildDupSet(rawTransactions.value))

export const stats = computed(() => createStats(transactions.value, settings.value))

export const colorFor = computed(() => buildColorMap(transactions.value))

export const plaidItems = ref<PlaidItemView[]>([])
export const plaidHasSecret = ref(false)
export const plaidErrorCount = computed(() => plaidItems.value.filter((i) => i.lastError).length)

export async function loadPlaid() {
  try {
    const p = await api.getPlaid()
    plaidItems.value = p.items
    plaidHasSecret.value = p.hasSecret
  } catch {
    /* non-critical */
  }
}

export async function loadAll() {
  try {
    const [t, r, st] = await Promise.all([api.listTransactions(), api.listRules(), api.getSettings()])
    rawTransactions.value = t
    rules.value = r
    settings.value = { ...DEFAULT_SETTINGS, ...(st as Partial<Settings & PlaidSettings>) }
    loadError.value = ''
    loadPlaid()
  } catch (e) {
    loadError.value = (e as Error).message
  } finally {
    loaded.value = true
  }
}

/** Runs a mutation, then reloads. Returns true on success; toasts the error otherwise. */
async function mutate(fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await fn()
    await loadAll()
    return !loadError.value
  } catch (e) {
    toast((e as Error).message, true)
    return false
  }
}

export const addTransactions = (items: NewTransaction[]) => mutate(() => api.addTransactions(items))
export const deleteTransactions = (ids: number[]) => mutate(() => api.deleteTransactions(ids))
export const setManualCategory = (ids: number[], sub: Subcategory | null) => mutate(() => api.setManualCategory(ids, sub))
export const setAmount = (ids: number[], cents: number) => mutate(() => api.setAmount(ids, cents))
export const shiftDates = (ids: number[], days: number) => mutate(() => api.shiftDates(ids, days))
export const negateAmounts = (ids: number[]) => mutate(() => api.negateAmounts(ids))

export const addRules = (items: NewRule[], replace = false) => mutate(() => api.addRules(items, replace))
export const updateRule = (id: number, rule: NewRule) => mutate(() => api.updateRule(id, rule))
export const deleteRule = (id: number) => mutate(() => api.deleteRule(id))
export const moveRule = (id: number, to: 'top' | 'bottom') => mutate(() => api.moveRule(id, to))

let settingsTimer: ReturnType<typeof setTimeout> | undefined

/** Applies settings locally right away, and persists after a short debounce. */
export function updateSettings(patch: Partial<Settings & PlaidSettings>) {
  settings.value = { ...settings.value, ...patch }
  clearTimeout(settingsTimer)
  settingsTimer = setTimeout(flushSettings, 400)
}

/** Persists any pending settings change immediately. */
export async function flushSettings() {
  if (settingsTimer === undefined) return
  clearTimeout(settingsTimer)
  settingsTimer = undefined
  try {
    await api.putSettings({ ...settings.value })
  } catch (e) {
    toast('Failed to save settings: ' + (e as Error).message, true)
  }
}

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AddTransaction from '../modals/AddTransaction.vue'
import EditTransactions from '../modals/EditTransactions.vue'
import type { ResolvedTransaction } from '../lib/categories'
import { downloadCsv } from '../lib/csv'
import { formatDate, formatTimestamp, parseDate, timestampToDate } from '../lib/dates'
import { formatMoney, parseMoney, sumCents } from '../lib/money'
import { colorFor, transactions } from '../stores/data'
import { openModal } from '../stores/modal'

const FILTER_TYPES = ['default', 'starts with', 'does not contain', 'greater or equal', 'less or equal'] as const
const FILTER_COLUMNS = ['any', 'Date', 'Name', 'Amount', 'Category / Subcategory', 'Imported From', 'Imported On'] as const
const PAGE_SIZES = [50, 100, 200, 1000, 5000]
type SortKey = 'date' | 'name' | 'amount' | 'category' | 'subcategory' | 'importFrom' | 'importDate'

const filterText = ref('')
const appliedFilter = ref('')
const filterColumn = ref<(typeof FILTER_COLUMNS)[number]>('any')
const filterType = ref<(typeof FILTER_TYPES)[number]>('default')
const showHidden = ref(false)
const sortKey = ref<SortKey>('date')
const sortDir = ref<1 | -1>(-1)
const pageSize = ref(Number(localStorage.getItem('trxnsPageSize')) || 50)
const page = ref(0)
const selected = ref<Set<number>>(new Set())
const debouncing = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

function onFilterInput() {
  clearTimeout(timer)
  debouncing.value = true
  timer = setTimeout(applyFilter, 500)
}
function applyFilter() {
  clearTimeout(timer)
  debouncing.value = false
  appliedFilter.value = filterText.value.trim().toLowerCase()
}
function clearFilters() {
  filterText.value = ''
  filterColumn.value = 'any'
  filterType.value = 'default'
  applyFilter()
}
function onPaste() {
  setTimeout(() => (filterText.value = filterText.value.trim()))
}

// ---- filtering (ported from the old app, with string dates / cents) ----
function strMatches(value: string, f: string): boolean {
  value = value.toLowerCase()
  switch (filterType.value) {
    case 'default': return value.includes(f)
    case 'starts with': return value.startsWith(f)
    case 'does not contain': return !value.includes(f)
    default: return value === f
  }
}
function dateMatches(value: string, f: string): boolean {
  const d = parseDate(f)
  if (!d) return filterType.value === 'does not contain'
  switch (filterType.value) {
    case 'default': case 'starts with': return value === d
    case 'does not contain': return value !== d
    case 'greater or equal': return value >= d
    case 'less or equal': return value <= d
  }
}
function amountMatches(cents: number, f: string): boolean {
  const m = parseMoney(f.replace(/\$|,/g, ''))
  if (m === undefined || m === 0) return filterType.value === 'does not contain'
  switch (filterType.value) {
    case 'default': return m === cents
    case 'starts with': return String(cents / 100).startsWith(String(m / 100))
    case 'does not contain': return m !== cents
    case 'greater or equal': return cents >= m
    case 'less or equal': return cents <= m
  }
}
function matchesAny(t: ResolvedTransaction, f: string): boolean {
  if (strMatches(t.name, f) || strMatches(t.catName, f) || strMatches(t.subcatName, f) || strMatches(t.importFrom, f) || amountMatches(t.amount, f)) return true
  if (/^[$\d,]+$/.test(f)) return false // looks like an amount
  return dateMatches(t.date, f) || dateMatches(timestampToDate(t.importDate), f)
}
function matchesEvery(t: ResolvedTransaction, f: string): boolean {
  return (
    strMatches(t.name, f) && strMatches(t.catName, f) && strMatches(t.subcatName, f) && amountMatches(t.amount, f) &&
    dateMatches(t.date, f) && dateMatches(timestampToDate(t.importDate), f)
  )
}
function matches(t: ResolvedTransaction): boolean {
  const f = appliedFilter.value
  if (!f) return true
  const type = filterType.value
  switch (filterColumn.value) {
    case 'any':
      if (type === 'does not contain') return matchesEvery(t, f)
      if (type === 'default') return f.split(/(?<!\d,) (?!\d\d?:|[ap]m)/).every((w) => matchesAny(t, w))
      return matchesAny(t, f)
    case 'Category / Subcategory':
      if (type === 'default') return f.split(' ').every((w) => strMatches(t.catName, w) || strMatches(t.subcatName, w))
      if (type === 'does not contain') return strMatches(t.catName, f) && strMatches(t.subcatName, f)
      return strMatches(t.catName, f) || strMatches(t.subcatName, f)
    case 'Amount': return amountMatches(t.amount, f)
    case 'Name': return strMatches(t.name, f)
    case 'Imported From': return strMatches(t.importFrom, f)
    case 'Date': return dateMatches(t.date, f)
    case 'Imported On': return dateMatches(timestampToDate(t.importDate), f)
  }
}

const visible = computed(() => (showHidden.value ? transactions.value : transactions.value.filter((t) => t.catName !== 'hidden')))
const filtered = computed(() => visible.value.filter(matches))

function sortValue(t: ResolvedTransaction, key: SortKey): string | number {
  switch (key) {
    case 'amount': return t.amount
    case 'category': return t.catName.toLowerCase()
    case 'subcategory': return t.subcatName.toLowerCase()
    case 'importFrom': return t.importFrom.toLowerCase()
    case 'importDate': return t.importDate
    case 'name': return t.name.toLowerCase()
    case 'date': return t.date
  }
}
const sorted = computed(() => {
  const key = sortKey.value
  const dir = sortDir.value
  return [...filtered.value].sort((a, b) => {
    const x = sortValue(a, key)
    const y = sortValue(b, key)
    return (x < y ? -1 : x > y ? 1 : 0) * dir
  })
})
const pageCount = computed(() => Math.max(1, Math.ceil(sorted.value.length / pageSize.value)))
const rows = computed(() => sorted.value.slice(page.value * pageSize.value, (page.value + 1) * pageSize.value))
const total = computed(() => sumCents(filtered.value.map((t) => t.amount)))

function sortBy(key: SortKey) {
  if (sortKey.value === key) sortDir.value = sortDir.value === 1 ? -1 : 1
  else {
    sortKey.value = key
    sortDir.value = key === 'date' || key === 'amount' || key === 'importDate' ? -1 : 1
  }
}
const arrow = (key: SortKey) => (sortKey.value === key ? (sortDir.value === 1 ? ' ▲' : ' ▼') : '')

watch([appliedFilter, filterColumn, filterType, showHidden, transactions], () => {
  selected.value = new Set()
  page.value = 0
})
watch(pageSize, (v) => {
  localStorage.setItem('trxnsPageSize', String(v))
  page.value = 0
})

const allSelected = computed(() => filtered.value.length > 0 && selected.value.size === filtered.value.length)
function toggleAll() {
  selected.value = allSelected.value ? new Set() : new Set(filtered.value.map((t) => t.id))
}
function toggle(id: number) {
  const s = new Set(selected.value)
  s.has(id) ? s.delete(id) : s.add(id)
  selected.value = s
}
function editSelected() {
  openModal(EditTransactions, { transactions: filtered.value.filter((t) => selected.value.has(t.id)) })
}
function exportTransactions() {
  const header = ['Date', 'Name', 'Amount', 'Category', 'Subcategory', 'Imported From']
  const body = filtered.value.map((t) => [formatDate(t.date), t.name, formatMoney(t.amount), t.catName, t.subcatName, t.importFrom])
  downloadCsv([header, ...body], appliedFilter.value ? 'filtered-transactions.csv' : 'transactions.csv')
}
function colorStyle(t: ResolvedTransaction) {
  const c = colorFor.value(t.catName)
  return { background: c.background, border: `1px solid ${c.border}` }
}
</script>

<template>
  <div class="p4" style="padding-top: 8px">
    <div class="row between mb2" style="align-items: flex-end">
      <h2 style="margin: 0; padding: 7px 0">Transactions</h2>
      <div class="row grow" style="justify-content: center; align-items: flex-end">
        <label class="field" style="width: 40%">Filter
          <input v-model="filterText" type="text" @input="onFilterInput" @paste="onPaste" />
        </label>
        <label class="field">Filter Column
          <select v-model="filterColumn"><option v-for="c in FILTER_COLUMNS" :key="c">{{ c }}</option></select>
        </label>
        <label class="field">Filter Type
          <select v-model="filterType"><option v-for="t in FILTER_TYPES" :key="t">{{ t }}</option></select>
        </label>
        <button class="icon" :class="{ muted: !filterText }" style="font-size: 18px; font-weight: 700; line-height: 1" @click="clearFilters">✕</button>
      </div>
      <label class="toggle" style="padding: 7px 0"><input v-model="showHidden" type="checkbox" /> Include Hidden</label>
    </div>

    <div class="row between mb2">
      <div class="row">
        <button class="primary" @click="openModal(AddTransaction)">Add</button>
        <button v-if="filtered.length" @click="exportTransactions">Export ({{ filtered.length }})</button>
      </div>
      <span class="muted">
        <template v-if="debouncing">…</template>
        <template v-else-if="appliedFilter">Filtered to {{ filtered.length }} of {{ visible.length }} transactions (total {{ formatMoney(total) }})</template>
        <template v-else>{{ visible.length }} transactions (total {{ formatMoney(total) }})</template>
      </span>
      <button class="primary" :disabled="!selected.size" @click="editSelected">Edit Selected ({{ selected.size }})</button>
    </div>

    <table class="table trxn-table">
      <thead>
        <tr>
          <th class="sortable" @click="sortBy('date')">Date{{ arrow('date') }}</th>
          <th class="sortable" @click="sortBy('name')">Name{{ arrow('name') }}</th>
          <th class="sortable" @click="sortBy('amount')">Amount{{ arrow('amount') }}</th>
          <th class="sortable" @click="sortBy('category')">Category{{ arrow('category') }}</th>
          <th class="sortable" @click="sortBy('subcategory')">Subcategory{{ arrow('subcategory') }}</th>
          <th class="sortable" @click="sortBy('importFrom')">Imported From{{ arrow('importFrom') }}</th>
          <th class="sortable" @click="sortBy('importDate')">Imported On{{ arrow('importDate') }}</th>
          <th><input type="checkbox" :checked="allSelected" @change="toggleAll" /></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="t in rows" :key="t.id" style="height: 50px">
          <td>{{ formatDate(t.date) }}</td>
          <td>{{ t.name }}</td>
          <td>{{ formatMoney(t.amount) }}</td>
          <td>
            <span class="cat-box" :style="colorStyle(t)"></span>{{ t.catName }}
            <span v-if="t.catSource" class="muted" :title="t.catSource">ⓘ</span>
          </td>
          <td>{{ t.subcatName }}</td>
          <td>{{ t.importFrom || '(manually added)' }}</td>
          <td>{{ formatTimestamp(t.importDate) }}</td>
          <td><input type="checkbox" :checked="selected.has(t.id)" @change="toggle(t.id)" /></td>
        </tr>
      </tbody>
    </table>

    <div class="row mt4" style="justify-content: flex-end">
      <label class="row">Rows per page
        <select v-model.number="pageSize"><option v-for="s in PAGE_SIZES" :key="s" :value="s">{{ s }}</option></select>
      </label>
      <button :disabled="page === 0" @click="page--">‹</button>
      <span>{{ page + 1 }} / {{ pageCount }}</span>
      <button :disabled="page >= pageCount - 1" @click="page++">›</button>
    </div>
  </div>
</template>

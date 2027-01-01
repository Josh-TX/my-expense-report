<script setup lang="ts">
import { computed, ref } from 'vue'
import Modal from '../components/Modal.vue'
import FileDrop from '../components/FileDrop.vue'
import { parseCsv } from '../lib/csv'
import { formatDate } from '../lib/dates'
import { dupKey } from '../lib/dedupe'
import { formatMoney } from '../lib/money'
import { parseTransactions, ParseError, type ColumnRole, type ParsedGrid, type ParsedRow } from '../lib/parser'
import { addTransactions, dupSet } from '../stores/data'
import { closeModal } from '../stores/modal'
import { toast } from '../stores/toast'

const files = ref<File[]>([])
const imported = ref<File[]>([])
const currentFile = ref<File>()
const rawRows = ref<string[][]>([])
const overrides = ref<Partial<Record<ColumnRole, number>>>({})
const grid = ref<ParsedGrid>()
const selected = ref<Set<ParsedRow>>(new Set())
const expensesAreNegative = ref(false)

const duplicateRows = computed(() => {
  if (!grid.value) return new Set<ParsedRow>()
  return new Set(grid.value.rows.filter((r) => !r.invalidIndexes.length && dupSet.value.has(dupKey(r.date, r.name, r.amount))))
})
const invalidCount = computed(() => grid.value?.rows.filter((r) => r.invalidIndexes.length).length ?? 0)
const duplicateCount = computed(() => duplicateRows.value.size)
const incomeCount = computed(() => {
  if (!grid.value) return 0
  const valid = grid.value.rows.filter((r) => !r.invalidIndexes.length && !duplicateRows.value.has(r))
  return valid.filter((r) => (expensesAreNegative.value ? r.amount > 0 : r.amount < 0)).length
})

function formatBytes(bytes: number): string {
  if (!bytes) return '0 Bytes'
  const sizes = ['Bytes', 'KB', 'MB', 'GB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), sizes.length - 1)
  return `${parseFloat((bytes / Math.pow(1024, i)).toFixed(2))} ${sizes[i]}`
}

async function beginImport(file: File) {
  try {
    rawRows.value = await parseCsv(file)
    currentFile.value = file
    overrides.value = {}
    reparse(true)
  } catch (e) {
    alert((e as Error).message)
  }
}

function reparse(first = false): boolean {
  try {
    grid.value = parseTransactions(rawRows.value, currentFile.value!.name, overrides.value)
  } catch (e) {
    if (e instanceof ParseError) {
      alert(e.message)
      if (first) back()
      return false
    }
    throw e
  }
  selected.value = new Set(grid.value.rows.filter((r) => !r.invalidIndexes.length && !duplicateRows.value.has(r)))
  if (first) {
    const valid = grid.value.rows.filter((r) => !r.invalidIndexes.length && !duplicateRows.value.has(r))
    // if most amounts are negative, assume expenses are negative in this file
    expensesAreNegative.value = valid.filter((r) => r.amount < 0).length > valid.length / 2
  }
  return true
}

function setRole(role: ColumnRole, col: number) {
  const prev = overrides.value
  overrides.value = { ...prev, [role]: col }
  if (!reparse()) {
    overrides.value = prev
    grid.value = parseTransactions(rawRows.value, currentFile.value!.name, prev)
  }
}
function roleOf(col: number): string {
  const g = grid.value!
  return g.nameColumnIndex === col ? 'name' : g.dateColumnIndex === col ? 'date' : g.amountColumnIndex === col ? 'amount' : ''
}
function changeRole(col: number, role: string) {
  if (role) setRole(role as ColumnRole, col)
}

function back() {
  grid.value = undefined
  currentFile.value = undefined
  selected.value = new Set()
}

function toggle(row: ParsedRow) {
  const s = new Set(selected.value)
  s.has(row) ? s.delete(row) : s.add(row)
  selected.value = s
}

function cellClass(row: ParsedRow, col: number): string {
  const g = grid.value!
  if (row.invalidIndexes.includes(col)) return 'invalid-cell'
  const important = [g.nameColumnIndex, g.dateColumnIndex, g.amountColumnIndex, g.catNameColumnIndex, g.subcatNameColumnIndex].includes(col)
  if (!important) return 'muted'
  if (row.invalidIndexes.length) return 'muted'
  if (duplicateRows.value.has(row)) return 'warning-cell'
  if (col === g.amountColumnIndex && (expensesAreNegative.value ? row.amount > 0 : row.amount < 0)) return 'success-cell'
  return ''
}
function cellText(row: ParsedRow, col: number): string {
  const g = grid.value!
  if (!row.invalidIndexes.includes(col)) {
    if (col === g.dateColumnIndex) return formatDate(row.date)
    if (col === g.amountColumnIndex) return formatMoney(row.amount)
  }
  return row.cells[col]
}

async function importSelected() {
  const g = grid.value!
  const sign = expensesAreNegative.value ? -1 : 1
  const items = [...selected.value].map((r) => {
    const sub = r.catName && r.subcatName && r.subcatName.toLowerCase() !== 'uncategorized' ? { catName: r.catName, subcatName: r.subcatName } : null
    return { date: r.date, name: r.name, amount: r.amount * sign, importFrom: g.filename, source: 'csv' as const, manualSubcategory: sub }
  })
  if (await addTransactions(items)) {
    toast(`Imported ${items.length} Transactions`)
    imported.value.push(currentFile.value!)
    back()
  }
}
</script>

<template>
  <Modal @close="closeModal">
    <template #header>
      <h2>Import Transactions</h2>
      <template v-if="grid">
        <span>{{ currentFile?.name }}</span>
        <label class="toggle"><input v-model="expensesAreNegative" type="checkbox" /> expenses are negative</label>
      </template>
    </template>

    <template v-if="grid">
      <table class="table">
        <thead>
          <tr>
            <th v-for="(_, col) in grid.rows[0]?.cells" :key="col">
              <select :value="roleOf(col)" @change="changeRole(col, ($event.target as HTMLSelectElement).value)">
                <option value="">—</option>
                <option value="name">name</option>
                <option value="date">date</option>
                <option value="amount">amount</option>
              </select>
              <div :class="roleOf(col) ? '' : 'muted'">{{ grid.headers?.[col] }}</div>
            </th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, i) in grid.rows" :key="i">
            <td v-for="(_, col) in row.cells" :key="col" :class="cellClass(row, col)">{{ cellText(row, col) }}</td>
            <td><input v-if="!row.invalidIndexes.length" type="checkbox" :checked="selected.has(row)" @change="toggle(row)" /></td>
          </tr>
        </tbody>
      </table>
    </template>
    <template v-else>
      <small class="muted">
        Files must be in CSV format. The app will likely infer the correct columns automatically. If it doesn't work, try editing the CSV file to
        have column headers titled "date", "amount", and "description".
      </small>
      <FileDrop multiple @files="files.push(...$event)" />
      <table v-if="files.length" class="table mt4">
        <thead><tr><th>file name</th><th>file type</th><th>file size</th><th></th></tr></thead>
        <tbody>
          <tr v-for="(f, i) in files" :key="i">
          <td>{{ f.name }}</td><td>{{ f.type }}</td><td>{{ formatBytes(f.size) }}</td>
          <td class="row" style="justify-content: flex-end">
            <button v-if="imported.includes(f)" class="accent" disabled>Imported!</button>
            <button v-else class="primary" @click="beginImport(f)">Begin Import</button>
            <button class="icon" @click="files = files.filter((z) => z !== f)">✕</button>
          </td>
        </tr></tbody>

      </table>
    </template>

    <template #footer>
      <div v-if="invalidCount" class="invalid-cell chip">{{ invalidCount }} invalid rows</div>
      <div v-if="duplicateCount" class="warning-cell chip">{{ duplicateCount }} duplicate rows</div>
      <div v-if="incomeCount" class="success-cell chip">{{ incomeCount }} income rows</div>
      <span class="grow"></span>
      <button @click="closeModal">Close</button>
      <template v-if="grid">
        <button @click="back">Back</button>
        <button class="primary" :disabled="!selected.size" @click="importSelected">Import ({{ selected.size }})</button>
      </template>
    </template>
  </Modal>
</template>

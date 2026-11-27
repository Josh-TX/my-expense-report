<script setup lang="ts">
import { computed } from 'vue'
import Modal from '../components/Modal.vue'
import TrxnTable from '../components/TrxnTable.vue'
import { formatPeriod } from '../lib/format'
import { formatMoney } from '../lib/money'
import type { ReportColumn } from '../lib/report'
import { sum } from '../lib/stats'
import { transactions as allTransactions } from '../stores/data'
import { closeModal } from '../stores/modal'

const props = defineProps<{ date: string | number; column: ReportColumn | null; isYearly: boolean; average: number }>()

const title = computed(() => {
  const c = props.column
  let s = formatPeriod(props.date)
  if (!c || c.special === 'Total') return s
  if (c.special === 'Expenses') return s + ' - All Expenses'
  return s + ' - ' + c.catName + (c.subcatName ? ' - ' + c.subcatName : '')
})

const transactions = computed(() => {
  const prefix = String(props.date)
  const c = props.column
  return allTransactions.value
    .filter((t) => {
      if (!t.date.startsWith(prefix)) return false
      if (!c || c.special === 'Total') return true
      if (c.special === 'Expenses') return t.catName !== 'income'
      return t.catName === c.catName && (c.subcatName == null || c.subcatName === t.subcatName)
    })
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
})
const total = computed(() => sum(transactions.value.map((z) => z.amount)))
const diff = computed(() => Math.abs(props.average - total.value))
</script>

<template>
  <Modal size="md" @close="closeModal">
    <template #header>
      <div class="row between grow">
        <h1>{{ title }}</h1>
        <h2>
          {{ formatMoney(total) }}
          <small class="muted">(${{ Math.round(diff / 100).toLocaleString('en-US') }} {{ total >= average ? 'above' : 'below' }} average)</small>
        </h2>
      </div>
    </template>
    <TrxnTable :transactions="transactions" />
    <template #footer><button @click="closeModal">close</button></template>
  </Modal>
</template>

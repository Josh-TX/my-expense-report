<script setup lang="ts">
import type { ResolvedTransaction } from '../lib/categories'
import { formatDate } from '../lib/dates'
import { formatMoney } from '../lib/money'

defineProps<{ transactions: ResolvedTransaction[] }>()
</script>

<template>
  <table v-if="transactions.length" class="table compact">
    <tbody>
      <tr v-for="t in transactions" :key="t.id">
        <td>{{ formatDate(t.date) }}</td>
        <td>{{ formatMoney(t.amount) }}</td>
        <td>{{ t.name }}</td>
        <td>{{ t.catName }}</td>
        <td>{{ t.subcatName }}</td>
      </tr>
    </tbody>
  </table>
  <h3 v-else class="center mt4">No Transactions in this period</h3>
</template>

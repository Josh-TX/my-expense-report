<script setup lang="ts">
import { computed, ref } from 'vue'
import BarChart from '../components/BarChart.vue'
import DonutChart from '../components/DonutChart.vue'
import { plaidErrorCount, settings, stats, transactions, uncategorizedCount } from '../stores/data'
import { openModal } from '../stores/modal'
import FixUncategorized from '../modals/FixUncategorized.vue'
import ImportTransactions from '../modals/ImportTransactions.vue'
import ManageRules from '../modals/ManageRules.vue'
import PlaidModal from '../modals/PlaidModal.vue'

const donutDate = ref<string | number | undefined>()
const anyStats = computed(() => stats.value.catMonthStats.length > 0)
const anyTransactions = computed(() => transactions.value.length > 0)
</script>

<template>
  <div class="p4">
    <div class="row between">
      <h1>Dashboard</h1>
      <div class="row">
        <button v-if="uncategorizedCount" @click="openModal(FixUncategorized)">Fix Uncategorized ({{ uncategorizedCount }})</button>
        <button v-if="anyTransactions" @click="openModal(ManageRules)">Manage Category Rules</button>
        <button @click="openModal(PlaidModal)">Plaid<span v-if="plaidErrorCount" class="plaid-warn" title="A Plaid item failed to sync"> ⚠</span></button>
        <button class="primary" @click="openModal(ImportTransactions)">Import Transactions</button>
      </div>
    </div>
    <div v-if="anyStats" class="charts">
      <DonutChart :date="donutDate as string | undefined" />
      <BarChart @date-click="donutDate = $event" />
    </div>
    <h3 v-else-if="anyTransactions" class="center mt4">
      Unable to show graphs or reports because there isn't a full month of transactions
    </h3>
    <p v-if="anyStats && settings.recentMonthCount <= 60" class="muted mt4">
      <small>monthly average is based on the last {{ settings.recentMonthCount }} months</small>
    </p>
  </div>
</template>

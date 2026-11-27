<script setup lang="ts">
import { computed, ref } from 'vue'
import BarChart from '../components/BarChart.vue'
import Modal from '../components/Modal.vue'
import TrxnTable from '../components/TrxnTable.vue'
import { formatPeriod } from '../lib/format'
import { transactions as allTransactions } from '../stores/data'
import { closeModal } from '../stores/modal'

const props = defineProps<{ catName: string; subcatName?: string; isYearly: boolean }>()

const filteredDate = ref<string | number | undefined>()
const title = computed(() => props.catName + (props.subcatName ? ' - ' + props.subcatName : ''))

const columnTransactions = computed(() =>
  allTransactions.value
    .filter((t) => t.catName === props.catName && (!props.subcatName || t.subcatName === props.subcatName))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
)
const filtered = computed(() =>
  filteredDate.value == null ? columnTransactions.value : columnTransactions.value.filter((t) => t.date.startsWith(String(filteredDate.value))),
)
</script>

<template>
  <Modal @close="closeModal">
    <template #header>
      <div class="row grow" style="align-items: stretch; gap: 24px">
        <div class="col-between" style="min-width: 12rem">
          <h1>{{ title }}</h1>
          <div>
            <div v-if="filteredDate != null" class="muted">Filtered to</div>
            <div v-if="filteredDate == null" class="muted">Click on graph to filter</div>
            <h3 v-else>{{ formatPeriod(filteredDate) }}</h3>
          </div>
        </div>
        <div class="grow">
          <BarChart
            :cat-name="catName" :subcat-name="subcatName" :show-subcategories="true" :is-yearly="isYearly"
            :height="300" legend="right" @date-click="filteredDate = $event"
          />
        </div>
      </div>
    </template>
    <TrxnTable :transactions="filtered" />
    <template #footer><button @click="closeModal">close</button></template>
  </Modal>
</template>

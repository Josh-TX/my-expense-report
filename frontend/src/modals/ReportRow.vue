<script setup lang="ts">
import { computed, ref } from 'vue'
import DonutChart, { type DonutChartType, type DonutClickData } from '../components/DonutChart.vue'
import Modal from '../components/Modal.vue'
import TrxnTable from '../components/TrxnTable.vue'
import { categoryColors } from '../lib/chartData'
import { formatPeriod } from '../lib/format'
import { useLocalSetting } from '../lib/localSettings'
import { stats, transactions as allTransactions } from '../stores/data'
import { closeModal } from '../stores/modal'

const props = defineProps<{ date: string | number; isSubcategory: boolean; isYearly: boolean }>()

const largeGraph = useLocalSetting('largeGraph', false)
const isSubcategory = ref(props.isSubcategory)
const filterCat = ref('')
const filterSubcat = ref('')
const click = ref<DonutClickData | null>(null)

const periodTransactions = computed(() =>
  allTransactions.value.filter((t) => t.date.startsWith(String(props.date))).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
)
const filtered = computed(() => {
  const e = click.value
  if (!e) return periodTransactions.value
  if (e.subcatName != null) return periodTransactions.value.filter((z) => z.catName === e.catName && z.subcatName === e.subcatName)
  const names = [...e.movedToOtherCatNames, e.catName]
  return periodTransactions.value.filter((z) => names.includes(z.catName))
})

const chartType = computed<DonutChartType>(() => (largeGraph.value ? 'both' : isSubcategory.value ? 'subcategory' : 'category'))
const colorStyle = computed(() => {
  const c = categoryColors(stats.value)(click.value?.catName ?? '')
  return { background: c.background, border: '1px solid ' + c.border }
})

function donutClicked(e: DonutClickData | null) {
  click.value = e
  filterCat.value = e ? [...e.movedToOtherCatNames, e.catName].join(', ') : ''
  filterSubcat.value = e?.subcatName ?? ''
}
function reset() {
  donutClicked(null)
}
</script>

<template>
  <Modal @close="closeModal">
    <template #header>
      <div class="row between grow">
        <h1>{{ formatPeriod(date) }}</h1>
        <label class="toggle"><input v-model="largeGraph" type="checkbox" @change="reset" /> Large Graph</label>
      </div>
    </template>
    <div class="donut-wrap">
      <DonutChart :date="date" :chart-type="chartType" :is-yearly="isYearly" @item-click="donutClicked" />
      <div class="donut-filter">
        <span v-if="filterCat" class="muted">Filtered to</span>
        <span v-if="!filterCat" class="muted">Click on graph to filter</span>
        <h3 v-else>
          <span class="cat-box" :style="colorStyle" />{{ filterCat }}<template v-if="filterSubcat"> - {{ filterSubcat }}</template>
        </h3>
      </div>
      <label v-if="!largeGraph" class="toggle donut-subcat">
        <input v-model="isSubcategory" type="checkbox" @change="reset" /> Subcategories
      </label>
    </div>
    <TrxnTable :transactions="filtered" />
    <template #footer><button @click="closeModal">close</button></template>
  </Modal>
</template>

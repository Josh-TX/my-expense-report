<script setup lang="ts">
import { Chart, registerables, type ChartDataset } from 'chart.js'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getMonthlyBarData, getYearlyBarData } from '../lib/chartData'
import { formatDollars, formatPeriod } from '../lib/format'
import { theme } from '../lib/theme'
import { stats } from '../stores/data'

Chart.register(...registerables)

const props = withDefaults(defineProps<{ isYearly?: boolean; catName?: string; subcatName?: string; showSubcategories?: boolean; height?: number; legend?: 'top' | 'right' }>(), { height: 500, legend: 'top' })
const emit = defineEmits<{ dateClick: [date: string | number | undefined] }>()

const canvas = ref<HTMLCanvasElement>()
let chart: Chart | undefined
let dates: (string | number)[] = []

function render() {
  chart?.destroy()
  chart = undefined
  const data = props.isYearly
    ? getYearlyBarData(stats.value, props.catName, props.subcatName, props.showSubcategories)
    : getMonthlyBarData(stats.value, props.catName, props.subcatName, props.showSubcategories)
  if (!data || !canvas.value) return
  dates = data.items.map((z) => z.date)
  // datasets are indexed by position within a date; the first date's items define labels/colors
  const width = Math.max(...data.items.map((z) => z.items.length))
  const datasets: ChartDataset<'bar', number[]>[] = Array.from({ length: width }, (_, i) => {
    const ref = data.items.find((d) => d.items[i])!.items[i]
    return {
      label: ref.label,
      data: data.items.map((d) => (d.items[i]?.amount ?? 0) / 100),
      backgroundColor: ref.colorSet.background,
      hoverBackgroundColor: ref.colorSet.hover,
      borderColor: ref.colorSet.border,
      borderWidth: 1,
      borderSkipped: false,
    }
  })
  chart = new Chart(canvas.value, {
    type: 'bar',
    data: { labels: dates.map(formatPeriod), datasets },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      onClick: (_e, _els, c) => {
        const els = c.getElementsAtEventForMode(_e as unknown as Event, 'index', { intersect: false }, false)
        emit('dateClick', els.length ? dates[els[0].index] : undefined)
      },
      scales: {
        x: { stacked: true, ticks: { color: theme.normalText } },
        y: { stacked: true, ticks: { color: theme.mutedText, callback: (v) => formatDollars(+v * 100) } },
      },
      plugins: {
        tooltip: {
          itemSort: (a, b) => b.datasetIndex - a.datasetIndex,
          callbacks: {
            label: (t) => ` ${t.dataset.label}: ${formatDollars((t.raw as number) * 100)}`,
            footer: (items) => 'Total: ' + formatDollars(items.reduce((a, z) => a + (z.raw as number), 0) * 100),
          },
        },
        legend: { position: props.legend, reverse: true, labels: { color: theme.normalText } },
      },
    },
  })
}

onMounted(render)
watch(() => [stats.value, props.isYearly, props.catName, props.subcatName, props.showSubcategories], render)
onBeforeUnmount(() => chart?.destroy())
</script>

<template>
  <div :style="{ height: height + 'px' }"><canvas ref="canvas" /></div>
</template>

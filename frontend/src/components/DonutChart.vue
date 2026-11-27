<script setup lang="ts">
import { Chart, Interaction, registerables, type ChartDataset, type ChartEvent, type InteractionItem, type InteractionOptions } from 'chart.js'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getMonthlyDonutData, getYearlyDonutData, type DonutData, type DonutRing } from '../lib/chartData'
import { formatPeriod } from '../lib/format'
import { OuterLabelDrawer, type outerLabelData } from '../lib/outerLabelDrawer'
import { sum } from '../lib/stats'
import { theme } from '../lib/theme'
import { stats } from '../stores/data'

Chart.register(...registerables)

export type DonutChartType = 'both' | 'category' | 'subcategory'
export type DonutClickData = { catName: string; subcatName: string | undefined; movedToOtherCatNames: string[] }

const props = withDefaults(defineProps<{ date?: string | number; isYearly?: boolean; chartType?: DonutChartType }>(), { chartType: 'both' })
const emit = defineEmits<{ itemClick: [data: DonutClickData | null] }>()

const canvas = ref<HTMLCanvasElement>()
const clickable = ref(false)
const height = () => (props.chartType === 'both' ? 500 : 280)

const modeName = 'currentAverageSync-' + Math.random().toString(36).slice(2)

let chart: Chart<'doughnut', number[], string> | undefined
let donutData!: DonutData
let datasetIndexRingMap: Record<number, DonutRing> = {}
let dateLabel = ''
let averageType = ''
let maxTotal = 0
let minTotal = 0
let outerCircum = 360
let innerCircum = 360
let renderStart = 0
let activeItems: InteractionItem[] = []
let clickedItems: InteractionItem[] = []
let clickJustFired = false
let innerRotation = 0
let prevRotation = 0
let innerRotationStart = 0
let outerRingCount = 2

const money = (cents: number) => '$' + Math.round(cents / 100).toLocaleString('en-US')
const easeOut = (p: number) => 1 - Math.pow(1 - p, 3)
const progress = (since: number, ms: number) => Math.min(1, (Date.now() - since) / ms)

function percentStr(total: number, amount: number) {
  const percent = (amount / total) * 100
  const precision = percent >= 10 ? 3 : percent > 1 ? 2 : 1
  return percent.toPrecision(precision) + '%'
}

// ChartJs interaction modes decide which elements are highlighted. This custom mode highlights the
// current-period arc and its matching average arc together, and handles click selection.
function interactionMode(chart: Chart, e: ChartEvent, options: InteractionOptions, useFinalPosition?: boolean): InteractionItem[] {
  const modes = Interaction.modes as any
  const indexItems: InteractionItem[] = modes.index(chart, e, options, useFinalPosition)
  const pointItems: InteractionItem[] = modes.point(chart, e, options, useFinalPosition)
  activeItems = []
  if (pointItems.length === 1) {
    const otherDatasetIndex = outerRingCount === 2 ? (pointItems[0].datasetIndex + 3) % 6 : (pointItems[0].datasetIndex + 2) % 4
    const otherIndexItem = indexItems.find((z) => z.datasetIndex === otherDatasetIndex)
    activeItems = otherIndexItem ? [...pointItems, otherIndexItem] : [...pointItems]
  }
  if (e.type === 'click') {
    clickedItems = activeItems
    // chart.setActiveElements is unreliable (deselects when the mouse leaves), so backgrounds are updated manually
    const index = clickedItems.length ? clickedItems[0].index : null
    const datasetIndexes = outerRingCount === 2 ? [0, 1, 3, 4] : [0, 2]
    for (const di of datasetIndexes) {
      const ring = datasetIndexRingMap[di]
      let backgrounds = ring.items.map((z) => z.colorSet.background)
      if (index != null && clickedItems.some((z) => z.datasetIndex === di)) {
        backgrounds = [...backgrounds]
        backgrounds[index] = ring.items[index].colorSet.hover
      }
      chart.data.datasets[di].backgroundColor = backgrounds
    }
    if (!rotateInner(chart as any)) chart.update()
    if (!clickJustFired) {
      clickJustFired = true
      let clickData: DonutClickData | null = null
      if (index != null) {
        const ring = datasetIndexRingMap[pointItems[0].datasetIndex]
        clickData = {
          catName: ring.items[index].catName,
          subcatName: ring.items[index].subcatName,
          movedToOtherCatNames: [...(ring.items[index].containsMoveToOtherCatNames ?? [])],
        }
      }
      emit('itemClick', clickData)
      setTimeout(() => (clickJustFired = false), 25)
    }
  }
  clickable.value = !!pointItems.length
  return activeItems
}

function drawCenterLabel(chart: Chart, label: string, size: number, yOffset: number, color: string) {
  const { top, left, width, height } = chart.chartArea
  const cx = left + width / 2
  const cy = top + height / 2
  chart.ctx.textBaseline = 'middle'
  chart.ctx.textAlign = 'right'
  chart.ctx.font = size + 'px Arial'
  chart.ctx.fillStyle = color
  chart.ctx.fillText(label, outerRingCount === 2 ? cx + 45 : cx + 40, cy + yOffset)
}

function innerLabelBeforeDraw(chart: Chart) {
  const radius = Math.min(chart.chartArea.height, chart.chartArea.width) / 2
  const items = activeItems.length === 2 ? activeItems : clickedItems
  const d = donutData
  let mainRing = d.outerRings[0]
  let otherRing = d.innerRings[0]
  let index = 0
  let labelColor = theme.normalText
  const innerStart = outerRingCount === 2 ? 2 : 1
  const innerActive = items.length ? items[0].datasetIndex > innerStart : false

  if (outerRingCount === 2) {
    if (items.length) {
      const di = items[0].datasetIndex
      if (di === 1) [mainRing, otherRing] = [d.outerRings[1], d.innerRings[1]]
      else if (di === 3) [mainRing, otherRing] = [d.innerRings[0], d.outerRings[0]]
      else if (di === 4) [mainRing, otherRing] = [d.innerRings[1], d.outerRings[1]]
      index = items[0].index // both active items share an index
      labelColor = mainRing.items[index].colorSet.text
    }
  } else if (items.length) {
    if (items[0].datasetIndex === 2) [mainRing, otherRing] = [d.innerRings[0], d.outerRings[0]]
    index = items[0].index
    labelColor = mainRing.items[index].colorSet.text
  }

  const totalAmount = sum(mainRing.items.map((z) => z.amount))
  const amount = items.length ? mainRing.items[index].amount : totalAmount

  if (outerRingCount === 2 && radius > 172) {
    let label1 = ''
    let label2 = 'Total'
    if (items.length) {
      if (items.some((z) => z.datasetIndex === 0)) {
        label2 = d.outerRings[0].items[index].label
      } else {
        if (!d.outerRings[1].items[index].movedToOther) label1 = d.outerRings[1].items[index].catName
        label2 = d.outerRings[1].items[index].label
      }
    }
    if (label1) drawCenterLabel(chart, label1, 12, -80, labelColor)
    drawCenterLabel(chart, label2, 20, -62, labelColor)
    drawCenterLabel(chart, innerActive ? averageType : dateLabel, 12, -37, theme.mutedText)
    drawCenterLabel(chart, money(amount), 36, -12, labelColor)
    if (items.length) drawCenterLabel(chart, percentStr(totalAmount, amount), 20, 13, theme.mutedText)
    drawCenterLabel(chart, !innerActive ? averageType : dateLabel, 12, 50, theme.mutedText)
    const otherTotal = sum(otherRing.items.map((z) => z.amount))
    const otherAmount = items.length ? otherRing.items[index].amount : otherTotal
    drawCenterLabel(chart, money(otherAmount), 20, 70, labelColor)
    if (items.length) drawCenterLabel(chart, percentStr(otherTotal, otherAmount), 12, 85, theme.mutedText)
    return
  }

  // compact variant: narrow screens, or single-ring charts
  let label1 = 'Total'
  if (outerRingCount === 2 && items.length) {
    if (!items.some((z) => z.datasetIndex === 0) && !d.outerRings[1].items[index].movedToOther) {
      label1 = d.outerRings[1].items[index].catName
    }
  }
  if (items.length) {
    if (outerRingCount === 2 && items[0].datasetIndex === 2) {
      mainRing = d.innerRings[0]
      otherRing = d.outerRings[0]
    }
    label1 = mainRing.items[index].label
  }
  drawCenterLabel(chart, label1, 14, -35, labelColor)
  drawCenterLabel(chart, innerActive ? averageType : dateLabel, 12, -17, theme.mutedText)
  drawCenterLabel(chart, money(amount), 28, 5, labelColor)
  if (items.length) {
    drawCenterLabel(chart, percentStr(totalAmount, amount), 12, 25, theme.mutedText)
  } else {
    drawCenterLabel(chart, averageType, 10, 24, theme.mutedText)
    drawCenterLabel(chart, money(sum(otherRing.items.map((z) => z.amount))), 12, 36, theme.normalText)
  }
}

/** Dotted wedge showing the difference between current-period total and average total. */
function missingTotalSectionBeforeDraw(chart: Chart) {
  const animationProgress = progress(renderStart, 900)
  const ease = easeOut(animationProgress)
  const isInner = innerCircum < 360
  const ctx = chart.ctx
  const { top, left, width, height } = chart.chartArea
  const cx = left + width / 2
  const cy = top + height / 2
  const baseR = Math.min(width, height) / 2
  // "inner"/"outer" distinguish the current-period rings from the average rings
  const largeR = isInner ? baseR * 0.6 + baseR * 0.4 * (1.4 / 3.75) : baseR
  const smallR = isInner ? baseR * 0.6 : baseR * 0.6 + baseR * 0.4 * (1.75 / 3.75)
  const circum = isInner ? innerCircum : outerCircum
  let extraAngle = 0
  if (isInner) {
    const e = easeOut(progress(innerRotationStart, 800))
    extraAngle = ((prevRotation * (1 - e) + innerRotation * e) * Math.PI) / 180
  }
  // start/end angles: 0 is 12 o'clock, clockwise
  const startAngle = (circum / 180) * Math.PI * ease + extraAngle
  const endAngle = Math.PI * 2 * ease + extraAngle
  ctx.lineDashOffset = 0
  ctx.setLineDash([1, 4])
  ctx.strokeStyle = theme.mutedText
  ctx.beginPath()
  ctx.arc(cx, cy, largeR, startAngle - Math.PI / 2, endAngle - Math.PI / 2)
  ctx.lineTo(cx + Math.sin(endAngle) * smallR, cy - Math.cos(endAngle) * smallR)
  ctx.arc(cx, cy, smallR, endAngle - Math.PI / 2, startAngle - Math.PI / 2, true)
  ctx.fillStyle = theme.mutedText + '20'
  ctx.fill()
  const requiredDegrees = isInner ? 20 : 15
  if (baseR > 150 && 360 - circum > requiredDegrees) {
    const midAngle = (startAngle + endAngle - extraAngle * 2) / 2 + extraAngle
    const midR = (largeR + smallR) / 2
    ctx.font = '12px Arial'
    ctx.fillStyle = theme.mutedText
    ctx.textAlign = 'center'
    ctx.fillText(money(maxTotal - minTotal), cx + Math.sin(midAngle) * midR, cy - Math.cos(midAngle) * midR)
  }
}

/** Labels radiating outward from the outer rings. */
function outerLabelBeforeDraw(chart: Chart) {
  const animationProgress = progress(renderStart, 900)
  const toItems = (ring: DonutRing) => ring.items.map((z) => ({ displayText: z.label, amount: z.amount, color: z.colorSet.text }))
  const labelDatas: outerLabelData[] = [{ fontSize: 20, inwardPercent: 4, items: toItems(donutData.outerRings[0]) }]
  if (outerRingCount === 2) labelDatas.push({ fontSize: 12, inwardPercent: 14, items: toItems(donutData.outerRings[1]) })
  else labelDatas[0].fontSize = 14
  new OuterLabelDrawer(chart.ctx, chart.chartArea, labelDatas, outerCircum, animationProgress).drawLabels()
}

/** Rotates the average rings so the clicked arc lines up with its current-period counterpart. Returns true if an update ran. */
function rotateInner(chart: Chart<'doughnut', number[], unknown>): boolean {
  let target = 0
  if (clickedItems.length) {
    const item = clickedItems[0]
    const ringOffset = outerRingCount === 2 && (item.datasetIndex === 1 || item.datasetIndex === 4) ? 1 : 0
    const outerAmount = sum(donutData.outerRings[ringOffset].items.slice(0, item.index).map((z) => z.amount))
    const innerAmount = sum(donutData.innerRings[ringOffset].items.slice(0, item.index).map((z) => z.amount))
    target = ((outerAmount - innerAmount) / maxTotal) * 360
  }
  if (target === innerRotation) return false
  const e = easeOut(progress(innerRotationStart, 800))
  // accurate even if an earlier animation was interrupted, so the missing-total wedge stays aligned
  prevRotation = prevRotation * (1 - e) + innerRotation * e
  innerRotation = target
  innerRotationStart = Date.now()
  if (outerRingCount === 2) {
    chart.data.datasets[3].rotation = target
    chart.data.datasets[4].rotation = target
  } else {
    chart.data.datasets[2].rotation = target
  }
  chart.update()
  return true
}

function toDataset(ring: DonutRing, weight: number, circumference: number): ChartDataset<'doughnut', number[]> {
  return {
    data: ring.items.map((z) => z.amount),
    backgroundColor: ring.items.map((z) => z.colorSet.background),
    hoverBackgroundColor: ring.items.map((z) => z.colorSet.hover),
    borderColor: ring.items.map((z) => z.colorSet.border),
    borderWidth: 1,
    circumference,
    weight,
  }
}

function render() {
  chart?.destroy()
  chart = undefined
  const data = props.isYearly
    ? getYearlyDonutData(stats.value, props.date as number | undefined)
    : getMonthlyDonutData(stats.value, props.date as string | undefined)
  if (!data || !canvas.value) return
  if (props.chartType === 'category') {
    data.outerRings = [data.outerRings[0]]
    data.innerRings = [data.innerRings[0]]
  } else if (props.chartType === 'subcategory') {
    data.outerRings = [data.outerRings[1]]
    data.innerRings = [data.innerRings[1]]
  }
  donutData = data
  outerRingCount = data.outerRings.length
  const weights = data.innerRings.length === 2 ? [1, 0.35, 0.7] : [1, 0.25, 0.65]
  renderStart = Date.now()
  clickedItems = []
  activeItems = []
  innerRotation = 0
  prevRotation = 0
  dateLabel = formatPeriod(data.date)
  averageType = data.isYearly ? 'yearly average' : 'monthly average'

  const outerSum = sum(data.outerRings[0].items.map((z) => z.amount))
  const innerSum = sum(data.innerRings[0].items.map((z) => z.amount))
  maxTotal = Math.max(outerSum, innerSum)
  minTotal = Math.min(outerSum, innerSum)
  outerCircum = 360
  innerCircum = 360
  if (outerSum > innerSum) innerCircum = (360 * innerSum) / outerSum
  else if (innerSum > outerSum) outerCircum = (360 * outerSum) / innerSum

  const datasets: ChartDataset<'doughnut', number[]>[] = []
  let di = 0
  datasetIndexRingMap = {}
  for (const ring of data.outerRings) {
    datasetIndexRingMap[di++] = ring
    datasets.push(toDataset(ring, weights[0], outerCircum))
  }
  di++ // spacer dataset
  datasets.push({ data: [], backgroundColor: [], hoverBackgroundColor: [], borderColor: [], borderWidth: 1, circumference: 0, weight: weights[1] })
  for (const ring of data.innerRings) {
    datasetIndexRingMap[di++] = ring
    datasets.push(toDataset(ring, weights[2], innerCircum))
  }

  ;(Interaction.modes as any)[modeName] = interactionMode
  chart = new Chart<'doughnut', number[], string>(canvas.value, {
    type: 'doughnut',
    data: { datasets: datasets as any },
    options: {
      interaction: { mode: modeName as any },
      maintainAspectRatio: false,
      layout: { padding: { left: 120, right: 120, top: 22, bottom: 22 } },
      cutout: '60%',
      plugins: { tooltip: { enabled: false }, legend: { display: false } },
    },
    plugins: [
      { id: 'outerLabel', beforeDraw: outerLabelBeforeDraw },
      { id: 'innerLabel', beforeDraw: innerLabelBeforeDraw },
      { id: 'missingTotalSection', beforeDraw: missingTotalSectionBeforeDraw },
    ],
  })
}

onMounted(render)
watch(() => [stats.value, props.date, props.isYearly, props.chartType], render)
onBeforeUnmount(() => {
  chart?.destroy()
  delete (Interaction.modes as any)[modeName]
})
</script>

<template>
  <div :style="{ height: height() + 'px', cursor: clickable ? 'pointer' : 'default' }"><canvas ref="canvas" /></div>
</template>

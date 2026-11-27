<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { categoryColors } from '../lib/chartData'
import { downloadCsv } from '../lib/csv'
import { formatPeriod } from '../lib/format'
import { useLocalSetting } from '../lib/localSettings'
import { formatMoney } from '../lib/money'
import { buildReport, type ReportCell, type ReportHeader, type ReportRow, type ReportSummary } from '../lib/report'
import ReportCellModal from '../modals/ReportCell.vue'
import ReportColumnModal from '../modals/ReportColumn.vue'
import ReportRowModal from '../modals/ReportRow.vue'
import { stats } from '../stores/data'
import { currentModal, openModal } from '../stores/modal'

const props = defineProps<{ isYearly: boolean }>()

const showSubcategories = useLocalSetting('reportSubcat', false)
const showAverages = useLocalSetting('reportAverages', false)
const report = computed(() => buildReport(stats.value, props.isYearly, showSubcategories.value))
const color = computed(() => categoryColors(stats.value))

const selectedCell = ref<ReportCell | null>(null)
const selectedRow = ref<ReportRow | null>(null)
const selectedHeader = ref<ReportHeader | null>(null)
watch(currentModal, (m) => {
  if (!m) selectedCell.value = selectedRow.value = selectedHeader.value = null
})

const whole = (cents: number) => Math.round(cents / 100).toLocaleString('en-US')
const catBoxStyle = (h: ReportHeader) => ({ background: color.value(h.name).background, border: '1px solid ' + color.value(h.name).border })
const anyExtrapolated = computed(() => report.value?.rows.some((z) => z.extrapolated) ?? false)

function summaryText(s: ReportSummary) {
  const period = props.isYearly ? 'year' : 'month'
  return (
    `amount per ${period}: ${formatMoney(Math.round(s.amountPerPeriod))}  ` +
    `trxns per ${period}: ${Math.round(s.trxnsPerPeriod * 10) / 10}  ` +
    `amount per trxn: ${formatMoney(Math.round(s.amountPerTrxn))}`
  )
}

function cellClicked(cell: ReportCell, row: ReportRow, index: number) {
  selectedCell.value = cell
  openModal(ReportCellModal, {
    date: row.date, column: report.value!.columns[index], isYearly: props.isYearly, average: report.value!.columnSummaries[index].amountPerPeriod,
  })
}
function rowClicked(row: ReportRow) {
  selectedRow.value = row
  openModal(ReportRowModal, { date: row.date, isSubcategory: showSubcategories.value, isYearly: props.isYearly })
}
function headerClicked(header: ReportHeader, rowIndex: number, colIndex: number) {
  if (header.special) return
  selectedHeader.value = header
  const r = report.value!
  let catName: string
  let subcatName: string | undefined
  if (rowIndex === 0) {
    catName = header.name
  } else {
    const col = r.columns[colIndex]
    catName = col.catName!
    subcatName = col.subcatName
  }
  openModal(ReportColumnModal, { catName, subcatName, isYearly: props.isYearly })
}
/** index of a header's first column within `columns` */
function columnIndex(row: ReportHeader[], i: number) {
  return row.slice(0, i).reduce((a, h) => a + h.width, 0)
}

function exportCsv() {
  const r = report.value!
  const label = props.isYearly ? 'year' : 'month'
  const headerRows = r.headerRows.map((row) => [label, ...row.flatMap((h) => [h.name, ...Array(h.width - 1).fill('')])])
  if (headerRows.length === 2) headerRows[0][0] = ''
  const data: string[][] = r.rows.map((row) => [formatPeriod(row.date), ...row.cells.map((c) => formatMoney(c.amount))])
  if (showAverages.value) data.unshift(['Average', ...r.columnSummaries.map((z) => formatMoney(Math.round(z.amountPerPeriod)))])
  downloadCsv([...headerRows, ...data], props.isYearly ? 'yearly-report.csv' : 'monthly-report.csv')
}
</script>

<template>
  <div class="p4">
    <div class="row between">
      <h2>{{ isYearly ? 'Yearly' : 'Monthly' }} Report</h2>
      <button v-if="report" @click="exportCsv">Export to CSV</button>
      <div class="row" style="gap: 24px">
        <label class="toggle"><input v-model="showAverages" type="checkbox" /> Show Averages</label>
        <label class="toggle"><input v-model="showSubcategories" type="checkbox" /> Subcategories</label>
      </div>
    </div>

    <template v-if="report">
      <div class="report-wrap">
        <table class="table report">
          <thead>
            <tr v-for="(headerRow, ri) in report.headerRows" :key="ri" :class="{ 'sticky-header': ri === report.headerRows.length - 1 }">
              <th>{{ ri === report.headerRows.length - 1 ? (isYearly ? 'Year' : 'Month') : '' }}</th>
              <th
                v-for="(h, hi) in headerRow" :key="hi" :colspan="h.width"
                :class="{ 'clickable-cell': !h.special, 'selected-cell': h === selectedHeader }"
                @click="headerClicked(h, ri, columnIndex(headerRow, hi))"
              >
                <span v-if="ri === 0 && !h.special" class="cat-box" :style="catBoxStyle(h)" />{{ h.name }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="showAverages">
              <td class="muted">Average</td>
              <td v-for="(s, i) in report.columnSummaries" :key="i" class="muted" :title="summaryText(s)">{{ whole(s.amountPerPeriod) }}</td>
            </tr>
            <tr v-for="row in report.rows" :key="row.date">
              <td class="clickable-cell" :class="{ 'selected-cell': row === selectedRow }" @click="rowClicked(row)">
                {{ formatPeriod(row.date) }}{{ row.extrapolated ? '*' : '' }}
              </td>
              <td
                v-for="(cell, i) in row.cells" :key="i" class="clickable-cell"
                :class="{ 'good-cell': cell.deviation < 0, 'bad-cell': cell.deviation > 0, 'selected-cell': cell === selectedCell }"
                :style="{ '--report-cell-opacity': Math.abs(cell.deviation) }"
                @click="cellClicked(cell, row, i)"
              >
                {{ whole(cell.amount) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="isYearly && anyExtrapolated" class="muted">
        * Year is incomplete. The amounts are correct, but the cell's color is based on extrapolating the amount to a full year
      </p>
    </template>
    <h3 v-else class="center mt4">Unable to show reports because there isn't a full month of transactions</h3>
  </div>
</template>

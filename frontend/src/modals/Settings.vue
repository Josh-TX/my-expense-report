<script setup lang="ts">
import { reactive } from 'vue'
import Modal from '../components/Modal.vue'
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings'
import { flushSettings, settings, updateSettings } from '../stores/data'
import { closeModal } from '../stores/modal'

type Key = keyof Settings

const rules: Record<Key, (n: number) => boolean> = {
  recentMonthCount: (n) => Number.isInteger(n) && n >= 1,
  requiredDaysForLatestMonth: (n) => Number.isInteger(n) && n >= 1 && n <= 31,
  maxGraphCategories: (n) => Number.isInteger(n) && n >= 1,
  reportColorSevereZScore: (n) => n > 0,
  reportColorDeadZone: (n) => n >= 0,
}

// draft values: number, or '' when the input is empty
const draft = reactive<Record<Key, number | ''>>({ ...settings.value })

function isValid(key: Key) {
  const v = draft[key]
  return typeof v === 'number' && Number.isFinite(v) && rules[key](v)
}

function change(key: Key) {
  if (isValid(key)) updateSettings({ [key]: draft[key] })
}

function reset() {
  Object.assign(draft, DEFAULT_SETTINGS)
  updateSettings({ ...DEFAULT_SETTINGS })
  flushSettings()
}

async function close() {
  await flushSettings()
  closeModal()
}

const now = new Date()
const month = now.toLocaleString('en-US', { month: 'short' })
const year = now.getFullYear()
</script>

<template>
  <Modal title="Settings" @close="close">
    <div class="setting">
      <label class="field">Recent Month Count
        <input v-model.number="draft.recentMonthCount" type="number" step="1" :class="{ invalid: !isValid('recentMonthCount') }" @input="change('recentMonthCount')" />
      </label>
      <p>
        Whenever the app displays a monthly average, it technically should say "Average over the last N months", where N is configured here.
        This doesn't apply to yearly averages, just the monthly average.
        Having this low (1 or 2 years) can help the report have a more balanced mix of red and green colors among recent months.
      </p>
    </div>
    <hr />
    <div class="setting">
      <label class="field">Required Days for Latest Month
        <input v-model.number="draft.requiredDaysForLatestMonth" type="number" step="1" :class="{ invalid: !isValid('requiredDaysForLatestMonth') }" @input="change('requiredDaysForLatestMonth')" />
      </label>
      <p>
        Most graphs and charts in the app will group the transactions into months and just display the sum amount for the month.
        But the most recent month might have just a few days of transactions, and you probably don't want the report to have a row for an incomplete month.
        For example, if you choose 25, then in order for {{ month }} {{ year }} to be included, there must be a transaction on {{ month }}
        25th {{ year }} or any time later.
      </p>
    </div>
    <hr />
    <div class="setting">
      <label class="field">Max Graph Categories
        <input v-model.number="draft.maxGraphCategories" type="number" step="1" :class="{ invalid: !isValid('maxGraphCategories') }" @input="change('maxGraphCategories')" />
      </label>
      <p>
        The various graphs will display the categories ordered by amount (based on the recent average).
        So the highest category will be 1st and colored red, the 2nd highest category will be 2nd &amp; blue, etc.
        If you have many categories and find it overwhelming, you can limit how many different categories can be displayed on the graphs
        ("Other" and "Income" don't count toward this limit).
        Any category in excess of this limit will be displayed as a subcategory of the "other" category.
        There are only 8 colors (not counting other), so setting this higher than 8 may recycle colors.
      </p>
    </div>
    <hr />
    <div class="setting">
      <label class="field">Report color severe z-score
        <input v-model.number="draft.reportColorSevereZScore" type="number" step="any" :class="{ invalid: !isValid('reportColorSevereZScore') }" @input="change('reportColorSevereZScore')" />
      </label>
      <p>
        To determine what color a report cell should be, it calculates the cell's "Z-score".
        A high z-score will result in a gradually higher red color, and a negative z-score will result in a green color.
        A z-score is the difference from average, divided by the standard deviation.
        You can think of it as "how far away from the average, in terms of standard deviation units".
        The default is 2, and you probably want to keep this between 1 and 3 inclusive.
      </p>
    </div>
    <hr />
    <div class="setting">
      <label class="field">Report color deadzone
        <input v-model.number="draft.reportColorDeadZone" type="number" step="any" :class="{ invalid: !isValid('reportColorDeadZone') }" @input="change('reportColorDeadZone')" />
      </label>
      <p>
        The report page might have a column with a low standard deviation, and this can cause unimportant changes to
        be a severe color.
        The deadzone reduces the difference from the average before calculating the z-score.
        For example, if a column has an average of $50 and a standard deviation of 4, then a cell with $60 would
        normally have a z-score of +2.5 and might be bright red.
        But a deadzone of $5 would treat the cell as if it was $5 closer to the average ($55), and so the z-score will be just +1.25, and the cell will only be slightly red.
      </p>
    </div>
    <hr />
    <div class="center"><button @click="reset">reset to default</button></div>
    <template #footer><button @click="close">close</button></template>
  </Modal>
</template>

<style scoped>
.setting { display: grid; grid-template-columns: 1fr 3fr; gap: 16px; align-items: start; }
.setting p { margin: 0; }
hr { border: 0; border-top: 1px solid var(--border); margin: 16px 0; }
input.invalid { border-color: var(--danger); }
</style>

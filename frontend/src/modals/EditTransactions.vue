<script setup lang="ts">
import { computed, ref } from 'vue'
import Modal from '../components/Modal.vue'
import SubcategorySelect from '../components/SubcategorySelect.vue'
import type { ResolvedTransaction } from '../lib/categories'
import { addDays, formatDate } from '../lib/dates'
import { dollarsToCents, formatMoney } from '../lib/money'
import { deleteTransactions, negateAmounts, setAmount, setManualCategory, shiftDates } from '../stores/data'
import { closeModal } from '../stores/modal'
import { toast } from '../stores/toast'

const props = defineProps<{ transactions: ResolvedTransaction[] }>()

type Mode = '' | 'flip' | 'amount' | 'shift-date' | 'hide' | 'delete' | 'assign-cat' | 'remove-cat'
const mode = ref<Mode>('')
const catName = ref('')
const subcatName = ref('')
const isNew = ref(false)
const editedAmount = ref<number | null>(null)

const shiftDays = ref<number | null>(null)

function stepShift(by: number) {
  shiftDays.value = Math.max(-366, Math.min(366, (Number(shiftDays.value) || 0) + by))
}

const n = computed(() => props.transactions.length)
const each = computed(() => (n.value === 1 ? 'The transaction' : `Each of the ${n.value} transactions`))
const anyManualCats = computed(() => props.transactions.some((z) => z.hasManualCategory))
const ids = computed(() => props.transactions.map((z) => z.id))

const submitReady = computed(() => {
  switch (mode.value) {
    case '': return false
    case 'assign-cat': return !!catName.value.trim() && !!subcatName.value.trim() && subcatName.value.toLowerCase() !== 'uncategorized'
    case 'amount': return !!editedAmount.value
    case 'shift-date': return Number.isInteger(shiftDays.value) && shiftDays.value !== 0 && Math.abs(shiftDays.value!) <= 366
    default: return true
  }
})

async function submit() {
  const verbs: Record<string, string> = {
    flip: 'flip income/expenses for', amount: `set the amount to ${editedAmount.value} for`, 'shift-date': `shift the date by ${shiftDays.value} days for`, hide: 'hide', delete: 'delete',
    'assign-cat': 'assign a manual category to', 'remove-cat': 'remove the manual category from',
  }
  if (n.value > 1 && !confirm(`are you sure you want to ${verbs[mode.value]} all ${n.value} transactions?`)) return
  let ok = false
  let msg = ''
  switch (mode.value) {
    case 'flip': ok = await negateAmounts(ids.value); msg = `flipped income/expenses for ${n.value} transactions`; break
    case 'amount': ok = await setAmount(ids.value, dollarsToCents(editedAmount.value!)); msg = `edited amount for ${n.value} transactions`; break
    case 'shift-date': ok = await shiftDates(ids.value, shiftDays.value!); msg = `shifted the date of ${n.value} transactions`; break
    case 'delete': ok = await deleteTransactions(ids.value); msg = `deleted ${n.value} transactions`; break
    case 'hide': ok = await setManualCategory(ids.value, { catName: 'hidden', subcatName: 'hidden' }); msg = `hid ${n.value} transactions`; break
    case 'assign-cat':
      ok = await setManualCategory(ids.value, { catName: catName.value.trim(), subcatName: subcatName.value.trim() })
      msg = `assigned manual category to ${n.value} transactions`
      break
    case 'remove-cat': ok = await setManualCategory(ids.value, null); msg = `removed manual category from ${n.value} transactions`; break
  }
  if (ok) {
    toast(msg)
    closeModal()
  }
}
</script>

<template>
  <Modal size="md" title="Edit Transactions" @close="closeModal">
    <div style="height: 160px; display: flex; flex-direction: column; margin-bottom: 12px">
      <h4>Edits will affect the following transactions ({{ n }})</h4>
      <div style="overflow: auto">
        <table class="table compact">
          <tbody>
            <tr v-for="t in transactions" :key="t.id">
            <td>{{ formatDate(t.date) }}</td><td>{{ formatMoney(t.amount) }}</td><td>{{ t.name }}</td><td>{{ t.catName }}</td><td>{{ t.subcatName }}</td>
          </tr></tbody>

        </table>
      </div>
    </div>
    <div class="mb2">What would you like to do?</div>
    <div class="row" style="flex-wrap: wrap">
      <button :class="{ selected: mode === 'flip' }" @click="mode = 'flip'">Flip Income/Expense</button>
      <button :class="{ selected: mode === 'amount' }" @click="mode = 'amount'">Edit Amount</button>
      <button :class="{ selected: mode === 'shift-date' }" @click="mode = 'shift-date'">Shift Date</button>
      <button :class="{ selected: mode === 'hide' }" @click="mode = 'hide'">Hide Transactions</button>
      <button :class="{ selected: mode === 'delete' }" @click="mode = 'delete'">Delete Transactions</button>
      <button :class="{ selected: mode === 'assign-cat' }" @click="mode = 'assign-cat'">Assign Manual Category</button>
      <button v-if="anyManualCats" :class="{ selected: mode === 'remove-cat' }" @click="mode = 'remove-cat'">Remove Manual Category</button>
    </div>
    <div class="mt4">
      <div v-if="!mode" class="muted center">no edit operation selected</div>
      <template v-if="mode === 'flip'">
        {{ each }} will have its amount flipped. Positive amounts (expenses) will become negative (income), and vice versa. Duplicate
        detection uses the absolute value of the amount, so the import process should still detect potential duplicates.
      </template>
      <template v-if="mode === 'amount'">
        <div class="mb2">
          {{ each }} will have its amount set to <template v-if="editedAmount">{{ formatMoney(dollarsToCents(editedAmount)) }}</template
          ><template v-else>the input below</template>. This means the import process won't detect
          {{ n === 1 ? 'this transaction' : 'these transactions' }} as duplicates.
        </div>
        <label class="field">amount <input v-model.number="editedAmount" type="number" step="0.01" /></label>
      </template>
      <template v-if="mode === 'shift-date'">
        <div class="mb2">
          {{ each }} will have its date moved by this many days. Negative is earlier: -1 moves the 1st into the previous month.
          <template v-if="shiftDays && submitReady">
            {{ n === 1 ? 'New date' : 'First new date' }}: {{ formatDate(addDays(transactions[0].date, shiftDays)) }}
          </template>
        </div>
        <div class="row" style="align-items: flex-end">
          <label class="field">days <input v-model.number="shiftDays" class="no-spin" type="number" step="1" /></label>
          <button title="one day later" @click="stepShift(1)">▲</button>
          <button title="one day earlier" @click="stepShift(-1)">▼</button>
        </div>
      </template>
      <template v-if="mode === 'hide'">
        {{ each }} will be hidden, causing it to not appear in reports or visualizations. It will still be used to flag imported transactions as
        potential duplicates.
      </template>
      <template v-if="mode === 'delete'">
        {{ each }} will be deleted, completely removing it from storage. Typically this would be done for transactions imported by mistake;
        otherwise hiding is usually better, since hidden transactions can prevent duplicate imports.
      </template>
      <template v-if="mode === 'remove-cat'">
        {{ each }} will have its manual category removed, freeing it to be categorized by Category-Rules instead.
      </template>
      <template v-if="mode === 'assign-cat'">
        <div class="mb2">{{ each }} will be assigned the following manual category (which has higher precedence than Category-Rules):</div>
        <SubcategorySelect v-model:cat-name="catName" v-model:subcat-name="subcatName" v-model:is-new="isNew" />
        <span v-if="isNew">(a new Category/Subcategory will be created)</span>
      </template>
    </div>
    <template #footer>
      <button @click="closeModal">Close</button>
      <button class="primary" :disabled="!submitReady" @click="submit">Submit</button>
    </template>
  </Modal>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import Modal from '../components/Modal.vue'
import SubcategorySelect from '../components/SubcategorySelect.vue'
import ImportTransactions from './ImportTransactions.vue'
import { todayString } from '../lib/dates'
import { dollarsToCents } from '../lib/money'
import { addTransactions } from '../stores/data'
import { closeModal, openModal } from '../stores/modal'
import { toast } from '../stores/toast'

const name = ref('')
const amount = ref<number | null>(null)
const date = ref('')
const catName = ref('')
const subcatName = ref('')
const isNew = ref(false)

async function submit() {
  const cat = catName.value.trim()
  const sub = subcatName.value.trim()
  let error = ''
  if (!name.value.trim()) error = 'name required'
  else if (!amount.value) error = 'amount required'
  else if (!date.value) error = 'date required'
  else if (date.value > todayString() || date.value < '2000-01-01') error = 'invalid date'
  else if (cat && !sub) error = 'must provide subcategory when category is provided'
  else if (!cat && sub) error = 'must provide category when subcategory is provided'
  else if (sub.toLowerCase() === 'uncategorized') error = 'invalid subcategory name'
  if (error) return toast(error, true)

  const ok = await addTransactions([
    {
      date: date.value,
      name: name.value.trim(),
      amount: dollarsToCents(amount.value!),
      importFrom: 'manually added',
      source: 'manual',
      manualSubcategory: cat ? { catName: cat, subcatName: sub } : null,
    },
  ])
  if (ok) {
    toast('Transaction manually added')
    closeModal()
  }
}
</script>

<template>
  <Modal size="md" @close="closeModal">
    <template #header>
      <h2>Manually Add Transaction</h2>
      <button @click="openModal(ImportTransactions)">Import from File</button>
    </template>
    <div class="row" style="align-items: flex-end">
      <label class="field grow">name <input v-model="name" type="text" /></label>
      <label class="field">amount <input v-model.number="amount" type="number" step="0.01" /></label>
      <label class="field">date <input v-model="date" type="date" /></label>
    </div>
    <div class="mt4">
      <div class="mb2">Manual Category (optional)</div>
      <SubcategorySelect v-model:cat-name="catName" v-model:subcat-name="subcatName" v-model:is-new="isNew" />
      <span v-if="isNew">this will create a new Category/Subcategory</span>
    </div>
    <template #footer>
      <button @click="closeModal">Close</button>
      <button class="primary" @click="submit">Submit</button>
    </template>
  </Modal>
</template>

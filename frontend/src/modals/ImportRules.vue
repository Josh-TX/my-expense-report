<script setup lang="ts">
import { computed, ref } from 'vue'
import Modal from '../components/Modal.vue'
import FileDrop from '../components/FileDrop.vue'
import { parseCsv } from '../lib/csv'
import { addRules, rules } from '../stores/data'
import { closeModal } from '../stores/modal'
import { toast } from '../stores/toast'

type ParsedRule = { catName: string; subcatName: string; text: string; invalidIndexes: number[]; isDuplicate: boolean }

const parsed = ref<ParsedRule[] | null>(null)
const replace = ref(false)
const anyExisting = computed(() => rules.value.length > 0)

const invalidCount = computed(() => parsed.value?.filter((z) => z.invalidIndexes.length).length ?? 0)
const duplicateCount = computed(() => parsed.value?.filter((z) => !replace.value && z.isDuplicate).length ?? 0)
const toImport = computed(() => parsed.value?.filter((z) => !z.invalidIndexes.length && (replace.value || !z.isDuplicate)) ?? [])

async function processFiles(files: File[]) {
  let data: string[][]
  try {
    data = await parseCsv(files[0])
  } catch (e) {
    return alert((e as Error).message)
  }
  const headers = data[0]
  let error = ''
  if (!headers || headers.length < 2) error = 'CSV had no data'
  else if (!['category', 'categories'].includes(headers[0].trim().toLowerCase())) error = `1st column's header must be "category"`
  else if (!['subcategory', 'subcategories'].includes(headers[1].trim().toLowerCase())) error = `2nd column's header must be "subcategory"`
  else if (!data.some((z) => z.length > 2)) error = 'must have 3 columns for category, subcategory, and matching text'
  if (error) return alert(error)

  const existing = new Set(rules.value.map((r) => r.text.toLowerCase()))
  const out: ParsedRule[] = []
  for (const row of data.slice(1)) {
    if (row.length < 3) continue
    const [catName, subcatName, text] = [0, 1, 2].map((j) => (row[j] ?? '').trim())
    const invalidIndexes = [catName, subcatName, text].flatMap((v, j) => (v ? [] : [j]))
    out.push({ catName, subcatName, text, invalidIndexes, isDuplicate: existing.has(text.toLowerCase()) })
  }
  parsed.value = out
}

async function doImport() {
  const items = toImport.value.map((z) => ({ catName: z.catName, subcatName: z.subcatName, text: z.text.toLowerCase() }))
  if (replace.value && !confirm('Are you sure you want to delete all existing category rules?')) return
  if (await addRules(items, replace.value)) {
    toast(replace.value ? `replaced all existing category rules with ${items.length} new rules` : `imported ${items.length} category rules`)
    closeModal()
  }
}
</script>

<template>
  <Modal @close="closeModal">
    <template #header>
      <h2>Import Category Rules</h2>
      <label v-if="parsed && anyExisting" class="toggle"><input v-model="replace" type="checkbox" /> replace existing Rules</label>
    </template>
    <table v-if="parsed" class="table">
      <thead><tr><th>Category</th><th>Subcategory</th><th>match text</th></tr></thead>
      <tbody>
        <tr v-for="(r, i) in parsed" :key="i" :class="{ muted: r.isDuplicate || r.invalidIndexes.length }">
        <td :class="{ 'invalid-cell': r.invalidIndexes.includes(0) }">{{ r.catName }}</td>
        <td :class="{ 'invalid-cell': r.invalidIndexes.includes(1) }">{{ r.subcatName }}</td>
        <td :class="{ 'invalid-cell': r.invalidIndexes.includes(2), 'warning-cell': !replace && !r.invalidIndexes.length && r.isDuplicate }">
          {{ r.text }}
        </td>
      </tr></tbody>

    </table>
    <FileDrop v-else :multiple="false" @files="processFiles" />
    <template #footer>
      <div v-if="invalidCount" class="invalid-cell chip">{{ invalidCount }} invalid rows</div>
      <div v-if="duplicateCount" class="warning-cell chip">{{ duplicateCount }} duplicate rows</div>
      <span class="grow"></span>
      <button @click="closeModal">Close</button>
      <template v-if="parsed">
        <button @click="parsed = null">Back</button>
        <button :class="replace ? 'warn' : 'primary'" @click="doImport">Import ({{ toImport.length }})</button>
      </template>
    </template>
  </Modal>
</template>

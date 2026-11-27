<script setup lang="ts">
import { computed, ref } from 'vue'
import Modal from '../components/Modal.vue'
import FixUncategorized from './FixUncategorized.vue'
import ImportRules from './ImportRules.vue'
import { downloadCsv } from '../lib/csv'
import { deleteRule, moveRule, rules, uncategorizedCount, updateRule } from '../stores/data'
import { closeModal, openModal } from '../stores/modal'
import { toast } from '../stores/toast'
import type { Rule } from '../lib/categories'

const filterText = ref('')
const deleteMenuFor = ref<number | null>(null)

const filtered = computed(() => {
  const lower = filterText.value.toLowerCase()
  if (!lower) return rules.value
  return rules.value.filter(
    (z) => z.text.includes(lower) || lower.includes(z.text) || z.catName.toLowerCase().startsWith(lower) || z.subcatName.toLowerCase().startsWith(lower),
  )
})

async function editText(rule: Rule) {
  const result = prompt(`enter new match text that resolves to ${rule.catName} - ${rule.subcatName}`, rule.text)
  if (result == null || result.toLowerCase() === rule.text) return
  if (!result.trim()) return toast('entered text was blank', true)
  const text = result.trim().toLowerCase()
  if (await updateRule(rule.id, { catName: rule.catName, subcatName: rule.subcatName, text })) {
    toast(`rule with text "${rule.text}" changed to "${text}"`)
  }
}
async function move(rule: Rule, to: 'top' | 'bottom') {
  if (await moveRule(rule.id, to)) toast(`rule with text "${rule.text}" moved to ${to}`)
}
async function remove(rule: Rule) {
  deleteMenuFor.value = null
  if (await deleteRule(rule.id)) toast(`rule with text "${rule.text}" deleted`)
}
function exportCsv() {
  downloadCsv([['Category', 'Subcategory', 'Match Text'], ...rules.value.map((r) => [r.catName, r.subcatName, r.text])], 'category-rules.csv')
}
</script>

<template>
  <Modal @close="closeModal">
    <template #header>
      <h2>Manage Category Rules</h2>
      <div class="row">
        <input v-model="filterText" type="text" placeholder="Filter" />
        <button class="icon" :class="{ muted: !filterText }" @click="filterText = ''">✕</button>
      </div>
      <div class="row">
        <button v-if="uncategorizedCount" @click="openModal(FixUncategorized)">Fix Uncategorized ({{ uncategorizedCount }})</button>
        <button @click="openModal(ImportRules)">Import from CSV</button>
        <button @click="exportCsv">Export to CSV</button>
        <button class="primary" @click="openModal(FixUncategorized, { isFixingUncat: false })">Add</button>
      </div>
    </template>
    <div style="height: 60vh">
      <table class="table">
        <thead>
          <tr><th>Category</th><th>Subcategory</th><th>match text</th><th>actions</th></tr>
        </thead>
        <tbody>
          <tr v-for="rule in filtered" :key="rule.id">
            <td>{{ rule.catName }}</td>
            <td>{{ rule.subcatName }}</td>
            <td>{{ rule.text }}</td>
            <td class="row">
              <button @click="editText(rule)">Edit Text</button>
              <button @click="move(rule, 'top')">Move to top</button>
              <button @click="move(rule, 'bottom')">Move to bottom</button>
              <button v-if="deleteMenuFor !== rule.id" @click="deleteMenuFor = rule.id">Delete ▾</button>
              <template v-else>
                <button class="warn" @click="remove(rule)">Delete "{{ rule.text }}" rule</button>
                <button @click="deleteMenuFor = null">Cancel</button>
              </template>
            </td>
          </tr>
        </tbody>
      </table>
      <template v-if="!filtered.length">
        <h3 class="center mt4">No Category-Rules Added</h3>
        <div class="center">To add category rules, click "fix uncategorized"</div>
      </template>
    </div>
    <template #footer>
      <span class="grow muted">Rules are evaluated top to bottom, and stop on first match</span>
      <button @click="closeModal">Close</button>
    </template>
  </Modal>
</template>

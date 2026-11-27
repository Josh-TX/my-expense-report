<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import Modal from '../components/Modal.vue'
import SubcategorySelect from '../components/SubcategorySelect.vue'
import { doesRuleTextMatch, isUncategorized, type ResolvedTransaction } from '../lib/categories'
import { formatDate } from '../lib/dates'
import { formatMoney, sumCents } from '../lib/money'
import { cleanName, getBestSuggestion, getSuggestionStrings } from '../lib/suggest'
import { addRules, setManualCategory, transactions } from '../stores/data'
import { closeModal } from '../stores/modal'
import { toast } from '../stores/toast'

type SuggestionInfo = { text: string; matches: ResolvedTransaction[]; conflicts: ResolvedTransaction[] }

const props = withDefaults(defineProps<{ isFixingUncat?: boolean }>(), { isFixingUncat: true })
const fixing = ref(props.isFixingUncat)

const skipped = ref<ResolvedTransaction[]>([])
const current = ref<ResolvedTransaction>()
const suggestionInfos = ref<SuggestionInfo[]>([])
const currentInfo = ref<SuggestionInfo>()
const ruleTextInput = ref('')
const isManual = ref(false)
const finished = ref(false)
const allowMismatch = ref(false)
const catName = ref('')
const subcatName = ref('')
const isNew = ref(false)

// snapshot taken at reset(): categorized vs uncategorized (excluding skipped names)
const catTrxns = ref<ResolvedTransaction[]>([])
const uncatTrxns = ref<ResolvedTransaction[]>([])

function reset() {
  ruleTextInput.value = ''
  current.value = undefined
  catName.value = ''
  subcatName.value = ''
  currentInfo.value = undefined
  suggestionInfos.value = []
  const all = transactions.value
  catTrxns.value = all.filter((z) => !isUncategorized(z))
  uncatTrxns.value = all.filter((z) => isUncategorized(z) && !skipped.value.some((s) => s.name === z.name))
}

function makeInfo(text: string): SuggestionInfo {
  return {
    text,
    conflicts: catTrxns.value.filter((t) => doesRuleTextMatch(t, text)),
    matches: uncatTrxns.value.filter((t) => doesRuleTextMatch(t, text)),
  }
}
const getSuggestions = (name: string) => getSuggestionStrings(cleanName(name)).map(makeInfo)

function updateNextUncat() {
  if (!uncatTrxns.value.length) {
    finished.value = true
    return
  }
  // pick the transaction whose best suggestion affects the greatest amount
  let best = uncatTrxns.value[0]
  let maxAmount = 0
  for (const t of uncatTrxns.value) {
    const sugg = getSuggestions(t.name)
    if (!sugg.length) continue
    const amount = Math.abs(sumCents(getBestSuggestion(sugg).matches.map((m) => m.amount)))
    if (amount > maxAmount) {
      maxAmount = amount
      best = t
    }
  }
  current.value = best
  suggestionInfos.value = getSuggestions(best.name)
  if (suggestionInfos.value.length) selectSuggestion(getBestSuggestion(suggestionInfos.value))
}

function selectSuggestion(info: SuggestionInfo) {
  currentInfo.value = info
  ruleTextInput.value = info.text
}
function ruleTextChanged() {
  currentInfo.value =
    suggestionInfos.value.find((z) => z.text.toLowerCase() === ruleTextInput.value.toLowerCase()) ?? makeInfo(ruleTextInput.value)
}
function isManualChange() {
  if (isManual.value) {
    currentInfo.value = undefined
    ruleTextInput.value = ''
  } else if (suggestionInfos.value.length) selectSuggestion(getBestSuggestion(suggestionInfos.value))
}

function back() {
  finished.value = false
  skipped.value.pop()
  reset()
  updateNextUncat()
}
function skip() {
  if (!current.value) return
  skipped.value.push(current.value)
  reset()
  updateNextUncat()
}

async function submit() {
  let error = ''
  if (!isManual.value && !ruleTextInput.value.trim()) error = 'rule text required'
  else if (!catName.value.trim()) error = 'category required'
  else if (!subcatName.value.trim() || subcatName.value.toLowerCase() === 'uncategorized') error = 'subcategory required'
  else if (fixing.value && !isManual.value && current.value && !doesRuleTextMatch(current.value, ruleTextInput.value) && !allowMismatch.value) {
    if (confirm("rule text doesn't match current transaction. Create Rule Anyways?")) allowMismatch.value = true
    else error = "rule text doesn't match current transaction"
  }
  if (error) return toast(error, true)

  const sub = { catName: catName.value.trim(), subcatName: subcatName.value.trim() }
  const ok = isManual.value
    ? await setManualCategory([current.value!.id], sub)
    : await addRules([{ ...sub, text: ruleTextInput.value.trim().toLowerCase() }])
  if (!ok) return
  reset()
  if (fixing.value) updateNextUncat()
  else finished.value = true
}

function startAddingRule() {
  finished.value = false
  fixing.value = false
}

onMounted(() => {
  reset()
  if (fixing.value) updateNextUncat()
})
</script>

<template>
  <Modal @close="closeModal">
    <template #header>
      <h2>{{ fixing ? 'Fix Uncategorized Transactions' : 'Add Category Rule' }}</h2>
    </template>

    <table v-if="current" class="table mb2">
      <thead><tr><th>Date</th><th>Name</th><th>Amount</th><th>Source</th></tr></thead>
      <tbody>
        <tr>
        <td>{{ formatDate(current.date) }}</td>
        <td>{{ current.name }}</td>
        <td>{{ formatMoney(current.amount) }}</td>
        <td>{{ current.importFrom }}</td>
      </tr></tbody>

    </table>

    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 12px">
      <div style="height: 160px; display: flex; flex-direction: column">
        <h4>Proposed rule would affect the following transactions ({{ currentInfo?.matches.length ?? 0 }})</h4>
        <div v-if="currentInfo" style="overflow: auto">
          <table class="table compact">
            <tbody>
              <tr v-for="m in currentInfo.matches" :key="m.id">
              <td>{{ formatDate(m.date) }}</td><td>{{ formatMoney(m.amount) }}</td><td>{{ m.name }}</td>
            </tr></tbody>

          </table>
        </div>
      </div>
      <div style="height: 160px; display: flex; flex-direction: column">
        <template v-if="currentInfo && currentInfo.conflicts.length">
          <h4>Proposed rule conflicts with already-categorized transactions</h4>
          <div style="overflow: auto">
            <table class="table compact">
              <tbody>
                <tr v-for="c in currentInfo.conflicts" :key="c.id">
                <td>{{ formatDate(c.date) }}</td><td>{{ formatMoney(c.amount) }}</td><td>{{ c.name }}</td>
                <td>{{ c.catName }}</td><td>{{ c.subcatName }}</td>
              </tr></tbody>

            </table>
          </div>
        </template>
      </div>
    </div>

    <template v-if="suggestionInfos.length">
      <h4>rule text suggestions</h4>
      <button
        v-for="info in suggestionInfos" :key="info.text" style="margin-right: 8px"
        :class="{ selected: info === currentInfo }" :disabled="isManual" @click="selectSuggestion(info)"
      >
        {{ info.text }} <span class="muted">({{ info.matches.length }})</span>
      </button>
    </template>

    <template v-if="!finished">
      <div class="row mt4" style="align-items: flex-start">
        <label class="field" style="width: 25%">
          rule text
          <input v-model="ruleTextInput" type="text" :disabled="isManual" @input="ruleTextChanged" />
        </label>
        <SubcategorySelect v-model:cat-name="catName" v-model:subcat-name="subcatName" v-model:is-new="isNew" class="grow" />
        <div class="field" style="display: flex; flex-direction: column; font-size: 12px; gap: 2px">
          <span aria-hidden="true">&nbsp;</span>
          <button :class="isNew ? 'accent' : 'primary'" style="font-size: 14px" @click="submit">
            <small v-if="isNew">new category/subcategory<br /></small>Submit
          </button>
        </div>
      </div>
    </template>
    <template v-else>
      <div v-if="fixing" class="center mt4">Done fixing uncategorized transactions</div>
      <div class="center" style="margin: 80px 0"><button class="primary" @click="startAddingRule">Add Category-Rule</button></div>
    </template>

    <template #footer>
      <label v-if="current" class="toggle" style="margin-right: auto">
        <input v-model="isManual" type="checkbox" @change="isManualChange" /> Assign Manual Category
      </label>
      <template v-if="fixing">
        <button v-if="skipped.length" @click="back">Back</button>
        <button @click="skip">Skip</button>
      </template>
      <button @click="closeModal">Close</button>
    </template>
  </Modal>
</template>

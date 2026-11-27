<script setup lang="ts">
import { computed, watchEffect } from 'vue'
import { subcategories } from '../stores/data'

const catName = defineModel<string>('catName', { default: '' })
const subcatName = defineModel<string>('subcatName', { default: '' })
const isNew = defineModel<boolean>('isNew', { default: false })

const catIsNew = computed(
  () => !!catName.value && !subcategories.value.some((s) => s.catName.toLowerCase() === catName.value.toLowerCase()),
)
const subcatIsNew = computed(
  () =>
    !!catName.value &&
    !!subcatName.value &&
    !subcategories.value.some(
      (s) => s.catName.toLowerCase() === catName.value.toLowerCase() && s.subcatName.toLowerCase() === subcatName.value.toLowerCase(),
    ),
)
watchEffect(() => (isNew.value = subcatIsNew.value))

// Quick-select buttons: categories until a category matches exactly, then its subcategories.
const exactCatSubs = computed(() =>
  catName.value
    ? subcategories.value.filter((s) => s.catName.toLowerCase() === catName.value.toLowerCase() && s.subcatName !== 'uncategorized')
    : [],
)
const showSubs = computed(() => exactCatSubs.value.length > 0)
const catButtons = computed(() => {
  const all = [...new Set(subcategories.value.map((s) => s.catName))]
  const f = catName.value.toLowerCase()
  return f ? all.filter((c) => c.toLowerCase().includes(f)) : all
})
const subButtons = computed(() => {
  const f = subcatName.value.toLowerCase()
  return f ? exactCatSubs.value.filter((s) => s.subcatName.toLowerCase().includes(f)) : exactCatSubs.value
})
</script>

<template>
  <div>
    <div class="row">
      <label class="field grow">
        category <small v-if="catIsNew">NEW</small>
        <input v-model="catName" type="text" placeholder="Enter a Category" />
      </label>
      <label class="field grow">
        subcategory <small v-if="subcatIsNew">NEW</small>
        <input v-model="subcatName" type="text" placeholder="Enter a Subcategory" />
      </label>
    </div>
    <div style="min-height: 68px; margin-top: 8px">
      <template v-if="!showSubs">
        <strong>Existing Categories:</strong>
        <button v-for="c in catButtons" :key="c" class="sm" style="margin: 2px 4px" @click="catName = c">{{ c }}</button>
      </template>
      <template v-else>
        <strong>Existing Subcategories of {{ catName }}:</strong>
        <button v-for="s in subButtons" :key="s.subcatName" class="sm" style="margin: 2px 4px" @click="subcatName = s.subcatName">
          {{ s.subcatName }}
        </button>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{ multiple?: boolean }>()
const emit = defineEmits<{ files: [files: File[]] }>()
const dragging = ref(false)
const input = ref<HTMLInputElement>()

function onDrop(e: DragEvent) {
  dragging.value = false
  const files = Array.from(e.dataTransfer?.files ?? [])
  if (files.length) emit('files', props.multiple ? files : files.slice(0, 1))
}
function onChange(e: Event) {
  const el = e.target as HTMLInputElement
  const files = Array.from(el.files ?? [])
  if (files.length) emit('files', files)
  el.value = ''
}
</script>

<template>
  <div
    class="dropzone"
    :class="{ dragging }"
    @dragover.prevent="dragging = true"
    @dragleave.prevent="dragging = false"
    @drop.prevent="onDrop"
  >
    <h3 v-if="dragging">Drop {{ multiple ? 'files' : 'file' }} here</h3>
    <template v-else>
      <h3>Drag {{ multiple ? 'files' : 'a file' }} here</h3>
      <div>or</div>
      <button @click="input?.click()">Browse Files</button>
      <input ref="input" type="file" :multiple="multiple" hidden accept=".csv,text/csv,text/plain" @change="onChange" />
    </template>
  </div>
</template>

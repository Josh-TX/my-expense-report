<script setup lang="ts">
import { onMounted, ref } from 'vue'

defineProps<{ title?: string; size?: 'md' | 'xl' }>()
const emit = defineEmits<{ close: [] }>()
const dlg = ref<HTMLDialogElement>()

onMounted(() => dlg.value?.showModal())
</script>

<template>
  <dialog ref="dlg" class="modal" :class="size === 'md' ? 'md' : ''" @cancel.prevent="emit('close')">
    <div class="modal-inner">
      <div class="modal-header">
        <slot name="header"><h2>{{ title }}</h2></slot>
      </div>
      <div class="modal-body"><slot /></div>
      <div v-if="$slots.footer" class="modal-footer"><slot name="footer" /></div>
    </div>
  </dialog>
</template>

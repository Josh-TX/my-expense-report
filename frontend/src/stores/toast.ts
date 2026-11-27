import { ref } from 'vue'

export type Toast = { id: number; message: string; error: boolean }

export const toasts = ref<Toast[]>([])
let nextId = 1

export function toast(message: string, error = false) {
  const id = nextId++
  toasts.value.push({ id, message, error })
  setTimeout(() => (toasts.value = toasts.value.filter((t) => t.id !== id)), 3000)
}

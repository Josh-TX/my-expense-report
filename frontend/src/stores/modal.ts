import { shallowRef, type Component } from 'vue'

type ModalState = { component: Component; props: Record<string, unknown> } | null

export const currentModal = shallowRef<ModalState>(null)

/** Opens a modal, replacing any currently open one. */
export function openModal(component: Component, props: Record<string, unknown> = {}) {
  currentModal.value = { component, props }
}

export function closeModal() {
  currentModal.value = null
}

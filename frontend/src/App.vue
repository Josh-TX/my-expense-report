<script setup lang="ts">
import { onMounted } from 'vue'
import { loaded, loadAll, loadError } from './stores/data'
import { currentModal, openModal } from './stores/modal'
import SettingsModal from './modals/Settings.vue'
import { toasts } from './stores/toast'

onMounted(loadAll)
</script>

<template>
  <nav class="navbar">
    <span class="title">My Expense Report</span>
    <RouterLink to="/" class="tab">Dashboard</RouterLink>
    <RouterLink to="/transactions" class="tab">Transactions</RouterLink>
    <RouterLink to="/monthly" class="tab">Monthly</RouterLink>
    <RouterLink to="/yearly" class="tab">Yearly</RouterLink>
    <button class="icon settings-btn" title="Settings" aria-label="Settings" @click="openModal(SettingsModal)">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">
        <path fill-rule="evenodd" d="M10.45 5.38 10.7 2.49h2.6l.25 2.89 3.41 1.97 2.63-1.23 1.3 2.25-2.38 1.66v3.94l2.38 1.66-1.3 2.25-2.63-1.23-3.41 1.97-.25 2.89h-2.6l-.25-2.89-3.41-1.97-2.63 1.23-1.3-2.25 2.38-1.66v-3.94L3.11 8.37l1.3-2.25 2.63 1.23ZM7.8 12a4.2 4.2 0 1 0 8.4 0 4.2 4.2 0 1 0-8.4 0Z" />
      </svg>
    </button>
  </nav>
  <div v-if="loadError" class="banner" style="background: var(--invalid-bg)">Failed to load data: {{ loadError }}</div>
  <RouterView v-if="loaded" />

  <component :is="currentModal.component" v-if="currentModal" v-bind="currentModal.props" />

  <div class="toasts">
    <div v-for="t in toasts" :key="t.id" class="toast" :class="{ error: t.error }">{{ t.message }}</div>
  </div>
</template>

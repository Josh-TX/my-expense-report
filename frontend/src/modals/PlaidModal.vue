<script setup lang="ts">
import { ref } from 'vue'
import Modal from '../components/Modal.vue'
import { api, type PlaidAddResult, type PlaidExport, type PlaidItemView } from '../api/client'
import { flushSettings, loadAll, loadPlaid, plaidHasSecret, plaidItems, settings, updateSettings } from '../stores/data'
import { closeModal } from '../stores/modal'
import { toast } from '../stores/toast'

const clientId = ref(settings.value.plaidClientId ?? '')
const env = ref(settings.value.plaidEnv ?? 'sandbox')
const secret = ref('')
const replacing = ref(false)
const busy = ref(false)
const fileInput = ref<HTMLInputElement>()

loadPlaid()

async function saveConfig() {
  updateSettings({ plaidClientId: clientId.value.trim(), plaidEnv: env.value })
  await flushSettings()
  if (secret.value.trim()) {
    try {
      await api.setPlaidSecret(secret.value)
      secret.value = ''
      replacing.value = false
      await loadPlaid()
    } catch (e) {
      return toast((e as Error).message, true)
    }
  }
  toast('Plaid settings saved')
}

async function run(fn: () => Promise<void>) {
  busy.value = true
  try {
    await fn()
  } catch (e) {
    toast((e as Error).message, true)
  } finally {
    busy.value = false
  }
}

async function afterAdd(r: PlaidAddResult) {
  await loadAll()
  if (r.syncError) toast(`Item saved, but sync failed: ${r.syncError}`, true)
  else toast(`${r.item.institutionName}: ${r.added} transactions added`)
}

type PlaidLink = { create(cfg: unknown): { open(): void } }
function loadLinkScript(): Promise<PlaidLink> {
  const w = window as unknown as { Plaid?: PlaidLink }
  if (w.Plaid) return Promise.resolve(w.Plaid)
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js'
    s.onload = () => (w.Plaid ? resolve(w.Plaid) : reject(new Error('Plaid Link failed to load')))
    s.onerror = () => reject(new Error('Plaid Link failed to load'))
    document.head.appendChild(s)
  })
}

function addItem() {
  return run(async () => {
    await saveConfig()
    const { linkToken } = await api.plaidLinkToken()
    const Plaid = await loadLinkScript()
    // modal <dialog> is in the top layer (above any z-index) and makes the rest of the page inert.
    // Plaid appends its iframe to <body>, so re-parent it into the dialog.
    const dlg = document.querySelector<HTMLDialogElement>('dialog.modal[open]')
    const obs = new MutationObserver(() => {
      const f = document.body.querySelector(':scope > iframe[id^="plaid-link-iframe"]')
      if (f && dlg) {
        dlg.appendChild(f)
        obs.disconnect()
      }
    })
    obs.observe(document.body, { childList: true })
    Plaid.create({
      token: linkToken,
      onSuccess: (publicToken: string, meta: { institution?: { name?: string } | null }) =>
        run(async () => afterAdd(await api.plaidAddItem(publicToken, meta.institution?.name ?? ''))),
      onExit: () => obs.disconnect(),
    }).open()
  })
}

async function exportItem(it: PlaidItemView) {
  await run(async () => {
    const data = await api.plaidExportItem(it.itemId)
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `plaid-${it.institutionName.replace(/[^\w-]+/g, '_')}.json`
    a.click()
    URL.revokeObjectURL(url)
  })
}

function importFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  run(async () => {
    let data: PlaidExport
    try {
      data = JSON.parse(await file.text())
    } catch {
      throw new Error('not a valid JSON file')
    }
    if (!data.itemId || !data.accessToken) throw new Error('file is missing itemId or accessToken')
    await afterAdd(await api.plaidImportItem(data))
    await loadPlaid()
  })
}

function deleteItem(it: PlaidItemView) {
  const msg =
    `Delete ${it.institutionName}? Its transactions are kept, but you'll need an exported backup of the item to reconnect it without Plaid Link.`
  if (!window.confirm(msg)) return
  run(async () => {
    await api.plaidDeleteItem(it.itemId)
    await loadPlaid()
  })
}

const fmt = (iso: string) => (iso ? new Date(iso).toLocaleString() : 'never')
</script>

<template>
  <Modal title="Plaid" @close="closeModal">
    <div class="row" style="align-items: flex-end">
      <label class="field grow">client id <input v-model="clientId" type="text" /></label>
      <label class="field">
        environment
        <select v-model="env"><option value="sandbox">sandbox</option><option value="production">production</option></select>
      </label>
      <div class="field grow">
        secret
        <div v-if="plaidHasSecret && !replacing" class="row">
          <span class="grow">••••••••••••</span>
          <button @click="replacing = true">Replace Secret</button>
        </div>
        <div v-else class="row">
          <input v-model="secret" class="grow" type="password" autocomplete="off" />
          <button v-if="plaidHasSecret" @click="replacing = false; secret = ''">Cancel</button>
        </div>
      </div>
      <button :disabled="busy" @click="run(saveConfig)">Save</button>
    </div>

    <div class="row between mt4">
      <h3>Items</h3>
      <div class="row">
        <button :disabled="busy" @click="fileInput?.click()">Import Item</button>
        <input ref="fileInput" type="file" accept="application/json,.json" hidden @change="importFile" />
        <button class="primary" :disabled="busy" @click="addItem">Add Item</button>
      </div>
    </div>
    <p v-if="!plaidItems.length" class="muted">No Plaid items yet. Transactions sync nightly at 2am.</p>
    <table v-else class="table">
      <thead>
        <tr><th>Institution</th><th>Transactions pulled</th><th>Last pulled</th><th>Status</th><th></th></tr>
      </thead>
      <tbody>
        <tr v-for="it in plaidItems" :key="it.itemId">
          <td>{{ it.institutionName }}</td>
          <td>{{ it.totalPulled }}</td>
          <td>{{ fmt(it.lastPulledAt) }}</td>
          <td :class="{ 'invalid-cell': it.lastError }">
            <template v-if="it.lastError">{{ it.lastError }} <small>({{ fmt(it.lastErrorAt) }})</small></template>
            <template v-else>ok</template>
          </td>
          <td class="row">
            <button class="sm" :disabled="busy" @click="exportItem(it)">Export</button>
            <button class="sm warn" :disabled="busy" @click="deleteItem(it)">Delete</button>
          </td>
        </tr>
      </tbody>
    </table>
    <template #footer><button @click="closeModal">Close</button></template>
  </Modal>
</template>

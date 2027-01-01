<script setup lang="ts">
import SiteVfsEndpoints from '@/components/SiteVfsEndpoints.vue'
import { ref, watch } from 'vue'
import { useVfsConfig, type VfsEndpoint } from '@/composables/useVfsConfig'
import { appFeatures } from '@/features/hub/appOnly'
import PrivacyLink from '@/components/PrivacyLink.vue'
import AccountSection from '@/components/AccountSection.vue'

const { vfsEndpoints, siteEndpoints, addEndpoint, updateEndpoint, removeEndpoint, hasToken } = useVfsConfig()

// Per-root "is a token stored" flag for the list display below — fetched
// async, never exposes the token itself. Recomputed whenever the endpoint
// list changes (add/remove/rename all change which roots exist).
const tokenConfigured = ref<Record<string, boolean>>({})
watch(
  vfsEndpoints,
  async (endpoints) => {
    const entries = await Promise.all(endpoints.map(async (e) => [e.root, await hasToken(e.root)] as const))
    tokenConfigured.value = Object.fromEntries(entries)
  },
  { immediate: true, deep: true },
)

const withNotifications = appFeatures()

const editingIndex = ref<number | null>(null) // null while the form is closed
const isNew = ref(false)
const form = ref<VfsEndpoint>({ root: '', baseUrl: '', token: '' })

function startAdd() {
  isNew.value = true
  editingIndex.value = -1
  form.value = { root: '', baseUrl: '', token: '' }
}

function startEdit(index: number) {
  const existing = vfsEndpoints.value[index]
  if (!existing) return
  isNew.value = false
  editingIndex.value = index
  // Token is never round-tripped back into the form — same "blank means
  // leave unchanged" pattern as the XMPP password in EditConnectionView.vue,
  // now that it lives in secure storage rather than plain localStorage.
  form.value = { ...existing, token: '' }
}

function cancel() {
  editingIndex.value = null
}

async function save() {
  if (!form.value.root || !form.value.baseUrl) return
  const endpoint: VfsEndpoint = {
    root: form.value.root,
    baseUrl: form.value.baseUrl,
    ...(form.value.token ? { token: form.value.token } : {}),
  }
  if (isNew.value) {
    await addEndpoint(endpoint)
  } else if (editingIndex.value !== null) {
    await updateEndpoint(editingIndex.value, endpoint)
  }
  editingIndex.value = null
}

</script>

<template>
  <div>
    <h5 class="text-light fw-semibold mb-4">Settings</h5>

    <AccountSection class="mb-4" />

    <div class="d-flex align-items-center gap-3 mb-3">
      <h6 class="text-light mb-0" style="font-size:0.9rem">VFS Endpoints</h6>
      <button class="btn btn-outline-secondary btn-sm ms-auto" @click="startAdd">
        <i class="bi bi-plus-lg me-1"></i>Add endpoint
      </button>
    </div>

    <p class="text-muted mb-3" style="font-size:0.8rem">
      Maps a VFS root name (the first path segment of paths like
      <code>pyobs/2024/07/03/image.fits.gz</code>, e.g. returned by
      <code>grab_data()</code>) to an HTTP base URL this browser can fetch directly.
    </p>

    <SiteVfsEndpoints :endpoints="siteEndpoints" />

    <p v-if="vfsEndpoints.length === 0 && siteEndpoints.length === 0 && editingIndex === null" class="text-muted" style="font-size:0.85rem">
      <i class="bi bi-info-circle me-1"></i>
      No VFS endpoints configured yet.
    </p>

    <div
      v-for="(endpoint, index) in vfsEndpoints"
      :key="endpoint.root"
      class="pyobs-card mb-2"
    >
      <div class="d-flex align-items-start gap-2">
        <div class="flex-grow-1">
          <div class="text-light fw-semibold" style="font-size:0.85rem">{{ endpoint.root }}</div>
          <div class="text-muted text-break" style="font-size:0.75rem">{{ endpoint.baseUrl }}</div>
          <div v-if="tokenConfigured[endpoint.root]" class="text-secondary" style="font-size:0.75rem">
            token configured
          </div>
        </div>
        <button class="btn btn-outline-secondary btn-sm" @click="startEdit(index)">
          <i class="bi bi-pencil"></i>
        </button>
        <button class="btn btn-outline-danger btn-sm" @click="removeEndpoint(index)">
          <i class="bi bi-trash"></i>
        </button>
      </div>
    </div>

    <!-- Add/edit form: stacked label-then-input, same mobile-friendly pattern as Shell's param inputs -->
    <div
      v-if="editingIndex !== null"
      class="pyobs-card mt-3"
    >
      <div class="mb-2">
        <label class="form-label mb-1 text-muted" style="font-size:0.8rem">Root name</label>
        <input v-model="form.root" type="text" class="form-control form-control-sm bg-dark border-secondary text-light" placeholder="pyobs" />
      </div>
      <div class="mb-2">
        <label class="form-label mb-1 text-muted" style="font-size:0.8rem">Base URL</label>
        <input v-model="form.baseUrl" type="text" class="form-control form-control-sm bg-dark border-secondary text-light" placeholder="https://archive.example.com/pyobs/" />
      </div>
      <div class="mb-3">
        <label class="form-label mb-1 text-muted" style="font-size:0.8rem">Token <span class="text-secondary">(optional)</span></label>
        <input
          v-model="form.token"
          type="password"
          class="form-control form-control-sm bg-dark border-secondary text-light"
          :placeholder="isNew ? '' : 'leave blank to keep unchanged'"
          autocomplete="off"
        />
      </div>
      <div class="d-flex gap-2">
        <button class="btn btn-primary btn-sm" :disabled="!form.root || !form.baseUrl" @click="save">Save</button>
        <button class="btn btn-outline-secondary btn-sm" @click="cancel">Cancel</button>
      </div>
    </div>

    <!-- What to be told about is on a page of its own, with the notifications of the portals. -->
    <RouterLink v-if="withNotifications" to="/notifications" class="pyobs-card mt-4 mb-2 d-flex align-items-center gap-2 text-light text-decoration-none" style="min-height: 44px; font-size: 0.85rem" data-testid="settings-notifications">
      <i class="bi bi-bell text-secondary"></i><span class="flex-grow-1">Choose notifications</span><i class="bi bi-chevron-right text-secondary"></i>
    </RouterLink>

    <PrivacyLink />
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { Capacitor } from '@capacitor/core'
import { useVfsConfig, type VfsEndpoint } from '@/composables/useVfsConfig'
import { useLinkedApps, type LinkedApp } from '@/composables/useLinkedApps'
import { usePushNotifications } from '@/composables/usePushNotifications'
import PrivacyLink from '@/components/PrivacyLink.vue'
import AccountSection from '@/components/AccountSection.vue'

const { vfsEndpoints, addEndpoint, updateEndpoint, removeEndpoint, hasToken } = useVfsConfig()
const { linkedApps, addLink, updateLink, removeLink } = useLinkedApps()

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

// Diagnostic only, for the push-notification feasibility spike (see
// specs/design/native-app-shell-capacitor.md) — lets a real device's
// registration outcome be checked without digging through logcat. App.vue
// already calls initialize() on mount; this just reads the same shared
// state.
const {
  token: pushToken,
  registrationError: pushError,
  lastReceived: pushLastReceived,
  notificationTypes: pushTypes,
  preferences: pushPreferences,
  setTypeEnabled: setPushTypeEnabled,
} = usePushNotifications()
const isNativePlatform = Capacitor.isNativePlatform()

// Human-readable labels for the wire enum values (pyobs-core's
// PushNotificationType). Not humanizeParamName() — these are enum values, not
// snake_case param names (see #44) — so it's a hand-written map, matching
// utils/weatherSensorLabel.ts, with the raw value as the fallback so a future
// server-side kind still renders.
const PUSH_TYPE_LABELS: Record<string, string> = {
  module_error: 'Module errors',
  log_error: 'Error log events',
  log_critical: 'Critical log events',
}
function pushTypeLabel(type: string): string {
  return PUSH_TYPE_LABELS[type] ?? type
}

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

const editingLinkIndex = ref<number | null>(null)
const isNewLink = ref(false)
const linkForm = ref<LinkedApp>({ label: '', url: '', icon: '', kind: 'other' })

function startAddLink() {
  isNewLink.value = true
  editingLinkIndex.value = -1
  linkForm.value = { label: '', url: '', icon: '', kind: 'other' }
}

function startEditLink(index: number) {
  const existing = linkedApps.value[index]
  if (!existing) return
  isNewLink.value = false
  editingLinkIndex.value = index
  linkForm.value = { ...existing }
}

function cancelLink() {
  editingLinkIndex.value = null
}

function saveLink() {
  if (!linkForm.value.label || !linkForm.value.url) return
  const app: LinkedApp = {
    label: linkForm.value.label,
    url: linkForm.value.url,
    ...(linkForm.value.icon ? { icon: linkForm.value.icon } : {}),
    kind: linkForm.value.kind ?? 'other',
  }
  if (isNewLink.value) {
    addLink(app)
  } else if (editingLinkIndex.value !== null) {
    updateLink(editingLinkIndex.value, app)
  }
  editingLinkIndex.value = null
}

// Broken/missing icon falls back to a generic glyph rather than a broken-image icon — swaps the
// <img> itself out for the fallback <i> via a per-row "did this icon fail" flag, since v-if can't
// react to the img's own load failure otherwise.
const brokenLinkIcons = ref<Record<number, boolean>>({})
</script>

<template>
  <div>
    <h5 class="text-light fw-semibold mb-4 page-title">Settings</h5>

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

    <p v-if="vfsEndpoints.length === 0 && editingIndex === null" class="text-muted" style="font-size:0.85rem">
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

    <div class="d-flex align-items-center gap-3 mb-3 mt-4">
      <h6 class="text-light mb-0" style="font-size:0.9rem">Linked Apps</h6>
      <button class="btn btn-outline-secondary btn-sm ms-auto" @click="startAddLink">
        <i class="bi bi-plus-lg me-1"></i>Add link
      </button>
    </div>

    <p class="text-muted mb-3" style="font-size:0.8rem">
      External pyobs apps to reach from here — opens in the browser (or, on a native build, the
      system browser), which is what handles staying logged in across them.
    </p>

    <p v-if="linkedApps.length === 0 && editingLinkIndex === null" class="text-muted" style="font-size:0.85rem">
      <i class="bi bi-info-circle me-1"></i>
      No linked apps configured.
    </p>

    <div
      v-for="(app, index) in linkedApps"
      :key="index"
      class="pyobs-card mb-2"
    >
      <div class="d-flex align-items-center gap-2">
        <img
          v-if="app.icon && !brokenLinkIcons[index]"
          :src="app.icon"
          alt=""
          width="20"
          height="20"
          style="border-radius:4px"
          @error="brokenLinkIcons[index] = true"
        />
        <i v-else class="bi bi-link-45deg text-secondary" style="font-size:1.1rem"></i>
        <div class="flex-grow-1">
          <div class="text-light fw-semibold" style="font-size:0.85rem">
            {{ app.label }}
            <span v-if="app.kind === 'weather'" class="badge text-bg-secondary ms-1" style="font-size:0.65rem">weather</span>
          </div>
          <div class="text-muted text-break" style="font-size:0.75rem">{{ app.url }}</div>
        </div>
        <button class="btn btn-outline-secondary btn-sm" @click="startEditLink(index)">
          <i class="bi bi-pencil"></i>
        </button>
        <button class="btn btn-outline-danger btn-sm" @click="removeLink(index)">
          <i class="bi bi-trash"></i>
        </button>
      </div>
    </div>

    <div
      v-if="editingLinkIndex !== null"
      class="pyobs-card mt-3"
    >
      <div class="mb-2">
        <label class="form-label mb-1 text-muted" style="font-size:0.8rem">Label</label>
        <input v-model="linkForm.label" type="text" class="form-control form-control-sm bg-dark border-secondary text-light" placeholder="Portal" />
      </div>
      <div class="mb-2">
        <label class="form-label mb-1 text-muted" style="font-size:0.8rem">URL</label>
        <input v-model="linkForm.url" type="text" class="form-control form-control-sm bg-dark border-secondary text-light" placeholder="https://observe.example.com" />
      </div>
      <div class="mb-2">
        <label class="form-label mb-1 text-muted" style="font-size:0.8rem">Icon URL <span class="text-secondary">(optional)</span></label>
        <input v-model="linkForm.icon" type="text" class="form-control form-control-sm bg-dark border-secondary text-light" placeholder="https://observe.example.com/favicon.ico" />
      </div>
      <div class="form-check mb-3">
        <input
          id="link-kind-weather"
          class="form-check-input"
          type="checkbox"
          :checked="linkForm.kind === 'weather'"
          @change="linkForm.kind = ($event.target as HTMLInputElement).checked ? 'weather' : 'other'"
        />
        <label class="form-check-label text-muted" for="link-kind-weather" style="font-size:0.8rem">
          pyobs-weather instance <span class="text-secondary">(offered in home-screen widgets)</span>
        </label>
      </div>
      <div class="d-flex gap-2">
        <button class="btn btn-primary btn-sm" :disabled="!linkForm.label || !linkForm.url" @click="saveLink">Save</button>
        <button class="btn btn-outline-secondary btn-sm" @click="cancelLink">Cancel</button>
      </div>
    </div>

    <!-- Diagnostic panel for the push-notification feasibility spike (see
         specs/design/native-app-shell-capacitor.md) — not a user-facing
         setting, just visibility into registration outcome without logcat. -->
    <h6 class="text-light mb-2 mt-4" style="font-size:0.9rem">Push Notifications</h6>

    <!-- Per-account notification-type toggles (pyobs-web-client#57) — read on connect and
         written on toggle via PushNotifier's get/set_push_preferences. Only rendered when a v2
         module advertises them; a v1 PushNotifier (register only) shows nothing here. -->
    <div
      v-if="isNativePlatform && pushTypes.length > 0"
      class="pyobs-card mb-2"
      style="font-size:0.8rem"
    >
      <div class="text-muted text-uppercase mb-2" style="font-size:0.65rem; letter-spacing:.06em">
        Notification types
      </div>
      <div v-for="type in pushTypes" :key="type" class="form-check">
        <input
          :id="`push-type-${type}`"
          class="form-check-input"
          type="checkbox"
          :checked="pushPreferences.includes(type)"
          @change="setPushTypeEnabled(type, ($event.target as HTMLInputElement).checked)"
        />
        <label class="form-check-label text-light" :for="`push-type-${type}`">{{ pushTypeLabel(type) }}</label>
      </div>
    </div>

    <div class="pyobs-card" style="font-size:0.8rem">
      <div v-if="!isNativePlatform" class="text-muted">
        <i class="bi bi-info-circle me-1"></i>
        Native (Android/iOS) only — not available in the browser.
      </div>
      <template v-else>
        <div v-if="pushToken" class="text-success mb-1">
          <i class="bi bi-check-circle me-1"></i>Registered
        </div>
        <div v-if="pushToken" class="text-muted text-break mb-2" style="font-size:0.7rem">{{ pushToken }}</div>
        <div v-if="pushError" class="text-danger mb-2">{{ pushError }}</div>
        <div v-if="!pushToken && !pushError" class="text-muted">
          <span class="spinner-border spinner-border-sm me-1" role="status"></span>Registering…
        </div>
        <div v-if="pushLastReceived" class="mt-2">
          <div class="text-muted text-uppercase mb-1" style="font-size:0.65rem; letter-spacing:.06em">Last received</div>
          <div class="text-light">{{ pushLastReceived.title }}</div>
          <div class="text-secondary">{{ pushLastReceived.body }}</div>
        </div>
      </template>
    </div>

    <PrivacyLink />
  </div>
</template>

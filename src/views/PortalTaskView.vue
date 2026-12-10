<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import AccountSection from '@/components/AccountSection.vue'
import { fetchTask, patchTask, type PortalTask, type TaskError } from '@/features/portal/api'
import { changedFields, draftErrors, draftOf, NAME_MAX, type TaskDraft } from '@/features/portal/taskForm'
import { portalApiOf } from '@/features/portal/usePortalSite'

// One task: name, priority, duration and active can be changed here (the target comes in step 5).
const route = useRoute()
const domain = computed(() => String(route.params.domain))
const code = computed(() => String(route.params.task))

const task = ref<PortalTask | null>(null)
const loading = ref(true)
const error = ref<TaskError | 'noPortal' | null>(null)
const draft = ref<TaskDraft>({ name: '', priority: '', minutes: '', active: false })
const saving = ref(false)
// What the last save said: a message, or the portal's per-field complaints.
const notice = ref<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null)
const fieldErrors = ref<Record<string, string[]>>({})

async function load(): Promise<void> {
  loading.value = true
  const api = await portalApiOf(domain.value)
  if (!api) {
    error.value = 'noPortal'
    loading.value = false
    return
  }
  const result = await fetchTask(api, code.value)
  loading.value = false
  if (result.ok) {
    task.value = result.value
    draft.value = draftOf(result.value)
    error.value = null
  } else error.value = result.error
}
onMounted(() => void load())

const local = computed(() => draftErrors(draft.value))
const changes = computed(() => (task.value ? changedFields(task.value, draft.value) : {}))
const dirty = computed(() => Object.keys(changes.value).length > 0)
const canSave = computed(() => dirty.value && Object.keys(local.value).length === 0 && !saving.value)

function messages(field: string): string[] {
  const own = local.value[field as keyof TaskDraft]
  const server = fieldErrors.value[field === 'minutes' ? 'duration' : field] ?? []
  return own ? [own, ...server] : server
}

async function save(): Promise<void> {
  const current = task.value
  if (!current || !canSave.value) return
  saving.value = true
  notice.value = null
  fieldErrors.value = {}
  const api = await portalApiOf(domain.value)
  const sent = changes.value
  const result = api ? await patchTask(api, current.id, sent) : null
  saving.value = false
  if (!result) {
    notice.value = { tone: 'danger', text: 'This site has no portal for this app.' }
  } else if (result.ok) {
    task.value = result.value
    draft.value = draftOf(result.value)
    notice.value = {
      tone: 'success',
      text: sent.active === true && Object.keys(sent).length === 1 ? 'Activated.' : 'Saved.',
    }
  } else if (result.error.kind === 'invalid') {
    fieldErrors.value = result.error.fields
    const other = Object.entries(result.error.fields).filter(([k]) => !['name', 'priority', 'duration', 'active'].includes(k))
    notice.value = {
      tone: 'danger',
      text: other.length ? other.map(([, m]) => m.join(' ')).join(' ') : 'The portal did not accept the values.',
    }
  } else if (result.error.kind === 'noAccess') {
    notice.value = { tone: 'danger', text: result.error.message || 'Your account may not change this task.' }
  } else if (result.error.kind === 'unknown') {
    // Maybe written, maybe not: show what the portal has now instead of sending again.
    await load()
    notice.value = { tone: 'warning', text: 'No clear answer from the portal. This is what it has now; check it before saving again.' }
  } else if (result.error.kind === 'signedOut') {
    error.value = result.error
  } else if (result.error.kind === 'notFound') {
    notice.value = { tone: 'danger', text: 'The task is gone.' }
  } else {
    notice.value = { tone: 'danger', text: 'The change could not be saved.' }
  }
}

const short = (klass: string) => klass.split('.').pop() ?? klass
const targetLine = computed(() => {
  const t = task.value?.target
  if (!t) return 'none'
  const parts = [short(t.class)]
  if (typeof t.name === 'string') parts.push(t.name)
  if (typeof t.ra === 'number' && typeof t.dec === 'number') parts.push(`RA ${t.ra.toFixed(4)}°, Dec ${t.dec.toFixed(4)}°`)
  return parts.join(' · ')
})
</script>

<template>
  <div
    class="vh-100 overflow-auto text-light p-3"
    style="background-color: #111316; padding-top: calc(1rem + env(safe-area-inset-top)) !important"
  >
    <div class="mx-auto" style="max-width: 720px">
      <div class="d-flex align-items-center gap-2 mb-3">
        <RouterLink :to="`/portal/${encodeURIComponent(domain)}`" class="btn btn-outline-secondary btn-sm" style="min-height: 36px">
          Back
        </RouterLink>
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">{{ task?.name || code }}</h1>
      </div>

      <div v-if="error === 'noPortal'" class="alert alert-secondary small">This site has no portal for this app.</div>
      <div v-else-if="error && error.kind === 'signedOut'">
        <p class="text-muted small">Your login has ended. Sign in again to see the task.</p>
        <AccountSection :return-to="route.fullPath" />
      </div>
      <div v-else-if="error && error.kind === 'noAccess'" class="alert alert-warning small">Your account may not see this task.</div>
      <div v-else-if="error && error.kind === 'notFound'" class="alert alert-secondary small">There is no task {{ code }}.</div>
      <div v-else-if="error" class="alert alert-danger small" data-testid="portal-error">The portal's answer could not be used.</div>
      <p v-else-if="loading" class="text-muted small"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…</p>

      <template v-else-if="task">
        <form class="pyobs-card mb-3" data-testid="portal-form" @submit.prevent="save">
          <div class="mb-3">
            <label class="form-label small text-muted" for="t-name">Name</label>
            <input id="t-name" v-model="draft.name" class="form-control" :maxlength="NAME_MAX + 10" autocomplete="off" style="min-height: 44px" />
            <div v-for="m in messages('name')" :key="m" class="text-danger small">{{ m }}</div>
          </div>
          <div class="row g-3 mb-3">
            <div class="col-6">
              <label class="form-label small text-muted" for="t-priority">Priority</label>
              <input id="t-priority" v-model="draft.priority" class="form-control" inputmode="decimal" autocomplete="off" style="min-height: 44px" />
              <div v-for="m in messages('priority')" :key="m" class="text-danger small">{{ m }}</div>
            </div>
            <div class="col-6">
              <label class="form-label small text-muted" for="t-minutes">Duration (min)</label>
              <input id="t-minutes" v-model="draft.minutes" class="form-control" inputmode="decimal" autocomplete="off" style="min-height: 44px" />
              <div v-for="m in messages('minutes')" :key="m" class="text-danger small">{{ m }}</div>
            </div>
          </div>
          <div class="form-check form-switch mb-3">
            <input id="t-active" v-model="draft.active" class="form-check-input" type="checkbox" role="switch" />
            <label class="form-check-label" for="t-active">Active</label>
            <div v-for="m in messages('active')" :key="m" class="text-danger small">{{ m }}</div>
          </div>
          <button type="submit" class="btn btn-primary" style="min-height: 44px" :disabled="!canSave" data-testid="portal-save">
            <span v-if="saving" class="spinner-border spinner-border-sm me-2" role="status"></span>Save
          </button>
          <div v-if="notice" class="alert mt-3 mb-0 small" :class="`alert-${notice.tone}`" role="status" data-testid="portal-notice">
            {{ notice.text }}
          </div>
        </form>

        <dl class="pyobs-card small mb-0" data-testid="portal-task">
          <dt class="text-muted">Code</dt>
          <dd>{{ task.id }}</dd>
          <dt class="text-muted">Project</dt>
          <dd>{{ task.project }}</dd>
          <dt class="text-muted">Target</dt>
          <dd>{{ targetLine }}</dd>
          <dt class="text-muted">Constraints</dt>
          <dd>{{ task.constraints.length ? task.constraints.map((c) => c.class.split('.').pop()).join(', ') : 'none' }}</dd>
          <dt class="text-muted">Merits</dt>
          <dd class="mb-0">{{ task.merits.length ? task.merits.map((m) => m.class.split('.').pop()).join(', ') : 'none' }}</dd>
        </dl>
      </template>
    </div>
  </div>
</template>

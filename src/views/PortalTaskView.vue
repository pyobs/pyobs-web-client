<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import AccountSection from '@/components/AccountSection.vue'
import { fetchTask, type PortalTask, type TaskError } from '@/features/portal/api'
import { portalApiOf } from '@/features/portal/usePortalSite'

// One task, read-only: what the editor (steps 3 to 5 of the plan) will change.
const route = useRoute()
const domain = computed(() => String(route.params.domain))
const code = computed(() => String(route.params.task))

const task = ref<PortalTask | null>(null)
const loading = ref(true)
const error = ref<TaskError | 'noPortal' | null>(null)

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
    error.value = null
  } else error.value = result.error
}
onMounted(() => void load())

const short = (klass: string) => klass.split('.').pop() ?? klass
const targetLine = computed(() => {
  const t = task.value?.target
  if (!t) return 'none'
  const parts = [short(t.class)]
  if (typeof t.name === 'string') parts.push(t.name)
  if (typeof t.ra === 'number' && typeof t.dec === 'number') parts.push(`RA ${t.ra.toFixed(4)}°, Dec ${t.dec.toFixed(4)}°`)
  return parts.join(' · ')
})
const minutes = computed(() => (task.value ? Math.round(task.value.duration / 60) : 0))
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

      <dl v-else-if="task" class="pyobs-card small mb-0" data-testid="portal-task">
        <dt class="text-muted">Code</dt>
        <dd>{{ task.id }}</dd>
        <dt class="text-muted">Project</dt>
        <dd>{{ task.project }}</dd>
        <dt class="text-muted">Status</dt>
        <dd>{{ task.active ? 'active' : 'inactive' }}</dd>
        <dt class="text-muted">Priority</dt>
        <dd>{{ task.priority }}</dd>
        <dt class="text-muted">Duration</dt>
        <dd>{{ minutes }} min</dd>
        <dt class="text-muted">Target</dt>
        <dd>{{ targetLine }}</dd>
        <dt class="text-muted">Constraints</dt>
        <dd>{{ task.constraints.length ? task.constraints.map((c) => c.class.split('.').pop()).join(', ') : 'none' }}</dd>
        <dt class="text-muted">Merits</dt>
        <dd class="mb-0">{{ task.merits.length ? task.merits.map((m) => m.class.split('.').pop()).join(', ') : 'none' }}</dd>
      </dl>
    </div>
  </div>
</template>

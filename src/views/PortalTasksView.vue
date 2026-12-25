<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AccountSection from '@/components/AccountSection.vue'
import { useSites } from '@/composables/useSites'
import { listTasks, type PortalTask, type TaskError } from '@/features/portal/api'
import { portalAdapterOf } from '@/composables/usePortalAdapter'
import { leave } from '@/utils/navigateBack'
import { siteHome } from '@/features/hub/siteNav'

// The tasks the portal shows this user, by project, read-only. Needs a Keycloak login, not XMPP.
const route = useRoute()
const router = useRouter()
const domain = computed(() => String(route.params.domain))
const siteName = computed(() => useSites().getSite(domain.value).site?.name ?? domain.value)

const tasks = ref<PortalTask[]>([])
const more = ref(false)
const loading = ref(true)
const error = ref<TaskError | 'noPortal' | null>(null)
const showInactive = ref(false)
const search = ref('')
let page = 1

async function load(reset: boolean): Promise<void> {
  loading.value = true
  const api = await portalAdapterOf(domain.value)
  if (!api) {
    error.value = 'noPortal'
    loading.value = false
    return
  }
  if (reset) page = 1
  const result = await listTasks(api, { all: showInactive.value, page })
  loading.value = false
  if (!result.ok) {
    error.value = result.error
    return
  }
  error.value = null
  tasks.value = reset ? result.value.tasks : [...tasks.value, ...result.value.tasks]
  more.value = result.value.more
}

function loadMore(): void {
  page += 1
  void load(false)
}
function setInactive(value: boolean): void {
  showInactive.value = value
  void load(true)
}
onMounted(() => void load(true))

const groups = computed(() => {
  const needle = search.value.trim().toLowerCase()
  const byProject = new Map<string, PortalTask[]>()
  for (const t of tasks.value) {
    if (needle && !`${t.id} ${t.name}`.toLowerCase().includes(needle)) continue
    byProject.set(t.project, [...(byProject.get(t.project) ?? []), t])
  }
  return [...byProject.entries()].sort(([a], [b]) => a.localeCompare(b))
})

function open(task: PortalTask): void {
  void router.push(`/portal/${encodeURIComponent(domain.value)}/tasks/${encodeURIComponent(task.id)}`)
}
</script>

<template>
  <div
    class="vh-100 overflow-auto text-light p-3"
    style="background-color: #111316; padding-top: calc(1rem + env(safe-area-inset-top)) !important; padding-bottom: calc(1rem + env(safe-area-inset-bottom) + var(--site-nav, 0px)) !important"
  >
    <div class="mx-auto" style="max-width: 720px">
      <div class="d-flex align-items-center gap-2 mb-3">
        <button type="button" class="btn btn-outline-secondary btn-sm" style="min-height: 36px" @click="leave(router, siteHome(domain))">Back</button>
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">Tasks · {{ siteName }}</h1>
        <RouterLink :to="`/portal/${encodeURIComponent(domain)}/schedule`" replace class="btn btn-outline-secondary btn-sm" style="min-height: 36px" data-testid="portal-schedule-link">
          Schedule
        </RouterLink>
        <RouterLink :to="`/portal/${encodeURIComponent(domain)}/tasks/new`" class="btn btn-outline-primary btn-sm text-nowrap" style="min-height: 36px" data-testid="portal-new-task">
          <i class="bi bi-plus-lg me-1"></i>New
        </RouterLink>
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          style="min-height: 36px"
          :disabled="loading"
          aria-label="Refresh"
          @click="load(true)"
        >
          <i class="bi bi-arrow-clockwise"></i>
        </button>
      </div>

      <div v-if="error === 'noPortal'" class="alert alert-secondary small">{{ siteName }} has no portal for this app.</div>
      <div v-else-if="error && error.kind === 'signedOut'">
        <p class="text-muted small">Your login has ended. Sign in again to see the tasks.</p>
        <AccountSection :return-to="route.fullPath" />
      </div>
      <div v-else-if="error && error.kind === 'noAccess'" class="alert alert-warning small">
        Your account has no access to the portal at {{ siteName }}.
      </div>
      <div v-else-if="error && error.kind === 'timeout'" class="alert alert-warning small">The portal did not answer in time.</div>
      <div v-else-if="error" class="alert alert-danger small" data-testid="portal-error">The portal's answer could not be used.</div>

      <template v-if="!error || tasks.length">
        <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
          <input v-model="search" type="search" class="form-control form-control-sm flex-grow-1" style="min-height: 36px" placeholder="Search code or name" />
          <div class="form-check form-switch mb-0">
            <input id="inactive" class="form-check-input" type="checkbox" :checked="showInactive" @change="setInactive(($event.target as HTMLInputElement).checked)" />
            <label class="form-check-label small" for="inactive">Inactive too</label>
          </div>
        </div>

        <p v-if="loading && tasks.length === 0" class="text-muted small">
          <span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…
        </p>
        <p v-else-if="groups.length === 0 && !error" class="text-muted small">No tasks.</p>

        <section v-for="[project, list] in groups" :key="project" class="mb-3">
          <h2 class="h6 text-muted">{{ project }}</h2>
          <div
            v-for="task in list"
            :key="task.id"
            class="pyobs-card mb-2 d-flex align-items-center gap-2"
            style="min-height: 56px; cursor: pointer"
            role="button"
            :data-testid="`portal-task-${task.id}`"
            @click="open(task)"
          >
            <div class="flex-grow-1 text-truncate">
              {{ task.name || task.id }}
              <div class="text-muted small">{{ task.id }} · priority {{ task.priority }}</div>
            </div>
            <span v-if="!task.active" class="badge bg-secondary">inactive</span>
            <i class="bi bi-chevron-right text-secondary"></i>
          </div>
        </section>

        <button v-if="more" type="button" class="btn btn-outline-secondary btn-sm" :disabled="loading" @click="loadMore">
          Load more
        </button>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BackButton from '@/components/BackButton.vue'
import AccountSection from '@/components/AccountSection.vue'
import { useAfterSignIn } from '@/composables/useAfterSignIn'
import { useBreakpoint } from '@/composables/useBreakpoint'
import { useChosenInView } from '@/composables/useChosenInView'
import { useSites } from '@/composables/useSites'
import { leavePage } from '@/composables/useUnsavedChanges'
import { listTasks, type PortalTask, type TaskError } from '@/features/portal/api'
import { isDate } from '@/features/portal/night'
import { readTask, withRead } from '@/features/portal/readTask'
import { portalAdapterOf } from '@/composables/usePortalAdapter'
import { goUp, leave, leaveSplit } from '@/utils/navigateBack'
import { siteHome } from '@/features/hub/siteNav'

// The tasks the portal shows this user, by project, read-only. Needs a Keycloak login, not XMPP. In wide windows the open
// task is next to it (SiteSplit.vue).
const route = useRoute()
const router = useRouter()
const domain = computed(() => String(route.params.domain))
const base = computed(() => `/portal/${encodeURIComponent(domain.value)}`)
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
  if (reset) {
    page = 1
    read.value = new Map()
  }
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
const signedOut = (): boolean => error.value !== null && error.value !== 'noPortal' && error.value.kind === 'signedOut'
useAfterSignIn(signedOut, () => void load(true))

// The task next to the list, and what its page has read or saved.
const { layout } = useBreakpoint()
const chosen = computed(() => (route.name === 'portal-task' ? String(route.params.task) : undefined))
const read = ref(new Map<string, PortalTask>())
watch(readTask, (now) => {
  if (now?.domain === domain.value) read.value = new Map(read.value).set(now.task.id, now.task)
})
const listed = computed(() => withRead(tasks.value, read.value, chosen.value))
const { root, onScroll } = useChosenInView(() => chosen.value, () => listed.value.length)

const groups = computed(() => {
  const needle = search.value.trim().toLowerCase()
  const byProject = new Map<string, PortalTask[]>()
  for (const t of listed.value) {
    if (needle && !`${t.id} ${t.name}`.toLowerCase().includes(needle)) continue
    byProject.set(t.project, [...(byProject.get(t.project) ?? []), t])
  }
  return [...byProject.entries()].sort(([a], [b]) => a.localeCompare(b))
})

function open(task: PortalTask): void {
  if (task.id === chosen.value) return
  const page = `${base.value}/tasks/${encodeURIComponent(task.id)}`
  // Next to the list another task replaces the one before, so that "Back" doesn't lead through all that were looked at.
  void (layout.value === 'split' ? router.replace(page) : router.push(page))
}

function back(): void {
  const home = siteHome(domain.value)
  if (layout.value !== 'split') return void leave(router, home)
  // Opened from the schedule: back to the night it was in. Or from the last observations.
  const night = chosen.value === undefined ? undefined : route.query.schedule
  const below = chosen.value === undefined ? undefined : `${base.value}/`
  const last = () => (night === undefined ? leave(router, home, below) : goUp(router, `${base.value}/schedule${isDate(night) ? `?night=${night}` : ''}`))
  void leavePage(() => leaveSplit(router, base.value, last, `${base.value}/tasks/`))
}
</script>

<template>
  <div
    ref="root"
    class="screen vh-100 overflow-auto text-light p-3"
    style="background-color: #111316; padding-top: calc(1rem + env(safe-area-inset-top)) !important; padding-bottom: calc(1rem + env(safe-area-inset-bottom) + var(--site-nav, 0px)) !important"
    @wheel.passive="onScroll"
    @touchmove.passive="onScroll"
  >
    <div class="mx-auto" style="max-width: 720px">
      <div class="d-flex align-items-center gap-2 mb-3">
        <BackButton @click="back" />
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">Tasks · {{ siteName }}</h1>
        <RouterLink :to="`${base}/tasks/new`" :replace="layout === 'split'" class="btn btn-outline-primary btn-sm text-nowrap" style="min-height: 36px" data-testid="portal-new-task">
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
            data-entry
            :aria-current="task.id === chosen ? 'page' : undefined"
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

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BackButton from '@/components/BackButton.vue'
import ServiceProblem from '@/components/portal/ServiceProblem.vue'
import { useAfterSignIn } from '@/composables/useAfterSignIn'
import { useBreakpoint } from '@/composables/useBreakpoint'
import { useChosenInView } from '@/composables/useChosenInView'
import { useArchive } from '@/composables/useArchive'
import { portalAdapterOf } from '@/composables/usePortalAdapter'
import { useSites } from '@/composables/useSites'
import { fetchTask, lastObservations, LAST_DAYS, type TaskError } from '@/features/portal/api'
import { formatUtc, mayHaveFrames, stateLabel, stateTone, type Observation } from '@/features/portal/observations'
import { lengthText } from '@/features/portal/timeline'
import { leave, leaveSplit } from '@/utils/navigateBack'
import { siteHome } from '@/features/hub/siteNav'

// What the telescope of a site observed last. A tap leads to the frames, or to the task if the site has no archive.
// In wide windows the frames are next to it (SiteSplit.vue).
const COUNT = 10
const route = useRoute()
const router = useRouter()
const domain = String(route.params.domain)
const base = `/portal/${encodeURIComponent(domain)}`
const siteName = computed(() => useSites().getSite(domain).site?.name ?? domain)
const { hasArchive } = useArchive(domain)

const list = ref<Observation[] | null>(null)
const names = ref(new Map<string, string>())
const error = ref<TaskError | null>(null)
const noPortal = ref(false)
const loading = ref(false)

async function load(): Promise<void> {
  loading.value = true
  const api = await portalAdapterOf(domain)
  noPortal.value = !api
  const result = api && (await lastObservations(api, COUNT, Date.now()))
  loading.value = false
  if (!api || !result) return
  error.value = result.ok ? null : result.error
  if (!result.ok) return
  list.value = result.value
  // Only the codes are in the list. A name that doesn't come is no problem, the code is there.
  const codes = new Set(result.value.map((o) => o.task).filter((t) => t && !names.value.has(t)))
  for (const code of codes) {
    void fetchTask(api, code).then((task) => {
      if (task.ok && task.value.name) names.value = new Map(names.value).set(code, task.value.name)
    })
  }
}
onMounted(() => void load())
useAfterSignIn(() => error.value?.kind === 'signedOut', () => void load())

const nameOf = (o: Observation): string => names.value.get(o.task) ?? (o.task || `Observation ${o.id}`)
const framesHere = (o: Observation): boolean => hasArchive.value && mayHaveFrames(o)
const target = (o: Observation): string | null =>
  framesHere(o) ? `${base}/observations/${o.id}/frames` : o.task ? `${base}/tasks/${encodeURIComponent(o.task)}` : null

// The observation whose frames are next to the list.
const { layout } = useBreakpoint()
const split = computed(() => layout.value === 'split')
const chosen = computed(() => (route.name === 'observation-frames' ? String(route.params.id) : undefined))
const { root, onScroll } = useChosenInView(() => chosen.value, () => list.value?.length ?? 0)

function goBack(): void {
  const home = siteHome(domain)
  if (!split.value) return void leave(router, home)
  // The frames may have been opened from a task or the schedule.
  const below = chosen.value === undefined ? undefined : `${base}/`
  void leaveSplit(router, `${base}/observations`, () => leave(router, home, below))
}
</script>

<template>
  <div ref="root" class="screen text-light" @wheel.passive="onScroll" @touchmove.passive="onScroll">
    <div class="mx-auto" style="max-width: 720px">
      <div class="d-flex align-items-center gap-2 mb-2">
        <BackButton @click="goBack" />
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">Last observations · {{ siteName }}</h1>
        <button type="button" class="btn btn-outline-secondary icon" aria-label="Refresh" :disabled="loading" @click="load"><i class="bi bi-arrow-clockwise"></i></button>
      </div>

      <p v-if="noPortal" class="text-muted small">{{ siteName }} has no portal for this app.</p>
      <ServiceProblem v-if="error" :error="error" service="portal" missing="The portal doesn't have them." />
      <p v-else-if="loading && !list" class="text-muted small"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…</p>
      <p v-else-if="list?.length === 0" class="text-muted small" data-testid="last-empty">Nothing was observed in the last {{ LAST_DAYS[LAST_DAYS.length - 1] }} days.</p>

      <div v-if="list?.length" class="pyobs-card py-0 overflow-hidden">
        <component
          :is="target(o) ? 'RouterLink' : 'div'"
          v-for="(o, i) in list"
          :key="o.id"
          :to="target(o) ?? undefined"
          :replace="target(o) ? split && framesHere(o) : undefined"
          data-entry
          :aria-current="String(o.id) === chosen ? 'page' : undefined"
          class="entry d-flex align-items-center gap-2 py-2 text-reset text-decoration-none"
          :class="{ 'border-top': i > 0 }"
          style="min-height: 56px"
          data-testid="last-observation"
        >
          <div class="flex-grow-1" style="min-width: 0">
            <div class="d-flex align-items-center gap-2">
              <span class="text-truncate flex-grow-1">{{ nameOf(o) }}</span>
              <span class="badge" :class="`text-bg-${stateTone(o.state)}`">{{ stateLabel(o.state) }}</span>
            </div>
            <div class="small text-muted text-truncate">{{ [formatUtc(o.start), lengthText(o.end - o.start), o.target].filter(Boolean).join(' · ') }}</div>
          </div>
          <i v-if="target(o)" class="bi bi-chevron-right text-secondary"></i>
        </component>
      </div>
    </div>
  </div>
</template>

<style scoped>
.screen {
  height: 100vh;
  overflow: auto;
  padding: calc(0.5rem + env(safe-area-inset-top)) 0.5rem calc(0.5rem + env(safe-area-inset-bottom) + var(--site-nav, 0px));
  background-color: #111316;
}
.target {
  min-height: 44px;
}
.icon {
  flex: none;
  width: 44px;
  height: 44px;
  padding: 0;
}
/* Up to the edges of the card. */
.entry[aria-current] {
  margin: 0 -0.75rem;
  padding-right: 0.75rem;
  padding-left: 0.75rem;
}
.border-top {
  border-color: #2d3035 !important;
}
</style>

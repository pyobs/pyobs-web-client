<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BackButton from '@/components/BackButton.vue'
import ServiceProblem from '@/components/portal/ServiceProblem.vue'
import { useAfterSignIn } from '@/composables/useAfterSignIn'
import { useBreakpoint } from '@/composables/useBreakpoint'
import { useChosenInView } from '@/composables/useChosenInView'
import { pipelineOf } from '@/composables/useReduction'
import { useSites } from '@/composables/useSites'
import { siteHome } from '@/features/hub/siteNav'
import type { TaskError } from '@/features/portal/api'
import { formatUtc } from '@/features/portal/observations'
import { lengthText } from '@/features/portal/timeline'
import { listNights, type Night, type ReductionSite } from '@/features/reduction/api'
import { openNight } from '@/features/reduction/openNight'
import { framesText, isActive, nightText, problems, statusLabel, statusTone } from '@/features/reduction/text'
import { leave, leaveSplit } from '@/utils/navigateBack'

// The nights reduced by the pipeline of a site, newest first. Read-only. In wide windows the open one is next to it (SiteSplit.vue).
const REFRESH_MS = 30_000
const route = useRoute()
const router = useRouter()
const domain = String(route.params.domain)
const siteName = computed(() => useSites().getSite(domain).site?.name ?? domain)

const nights = ref<Night[] | null>(null)
const site = ref<ReductionSite | null>(null)
const count = ref(0)
// How far the list was read, counting entries that could not be used.
const read = ref(0)
const error = ref<TaskError | null>(null)
const missing = ref(false)
const loading = ref(false)

// The first page again, or the next one.
async function load(more = false): Promise<void> {
  if (loading.value) return
  loading.value = true
  const pipeline = await pipelineOf(domain)
  missing.value = !pipeline
  const result = pipeline && (await listNights(pipeline.api, pipeline.site, more ? read.value : 0))
  loading.value = false
  if (!result) return
  error.value = result.ok ? null : result.error
  if (!result.ok) return
  const page = result.value
  site.value = page.site
  count.value = page.count
  // A new night moves the others down, so an answer can hold nights that are in the list already: the dates decide.
  const known = nights.value ?? []
  const fresh = new Set(page.nights.map((n) => n.date))
  nights.value = [...page.nights, ...known.filter((n) => !fresh.has(n.date))].sort((a, b) => (a.date < b.date ? 1 : -1))
  read.value = more ? read.value + page.size : Math.max(read.value, page.size)
}

let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  void load()
  timer = setInterval(() => {
    if (document.visibilityState === 'visible' && nights.value?.some((n) => isActive(n.status))) void load()
  }, REFRESH_MS)
})
onUnmounted(() => clearInterval(timer))
useAfterSignIn(() => error.value?.kind === 'signedOut', () => void load())

// The night next to the list.
const { layout } = useBreakpoint()
const split = computed(() => layout.value === 'split')
const chosen = computed(() => (route.name === 'reduction-night' ? Number(route.params.id) : undefined))
function isOpen(n: Night): boolean {
  const open = openNight.value
  return open?.domain === domain && open.id === chosen.value ? open.date === n.date : n.id === chosen.value
}
const { root, onScroll } = useChosenInView(() => nights.value?.find(isOpen)?.date, () => nights.value?.length ?? 0)

function back(): void {
  const home = siteHome(domain)
  void (split.value ? leaveSplit(router, `/reduction/${encodeURIComponent(domain)}`, () => leave(router, home)) : leave(router, home))
}

const path = (night: Night): string => `/reduction/${encodeURIComponent(domain)}/${night.id}`
const details = (n: Night): string => [framesText(n), n.started && n.finished ? lengthText(n.finished - n.started) : ''].filter(Boolean).join(' · ')
</script>

<template>
  <div ref="root" class="screen text-light" @wheel.passive="onScroll" @touchmove.passive="onScroll">
    <div class="mx-auto" style="max-width: 720px">
      <div class="d-flex align-items-center gap-2 mb-2">
        <BackButton @click="back" />
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">Reduction · {{ siteName }}</h1>
        <button type="button" class="btn btn-outline-secondary icon" aria-label="Refresh" :disabled="loading" @click="load()"><i class="bi bi-arrow-clockwise"></i></button>
      </div>

      <p v-if="missing" class="text-muted small" data-testid="reduction-missing">{{ siteName }} has no pipeline for this app.</p>
      <ServiceProblem v-if="error" :error="error" service="pipeline" missing="The pipeline doesn't know this site." />
      <p v-else-if="loading && !nights" class="text-muted small"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…</p>
      <template v-if="site">
        <p v-if="!site.enabled" class="text-muted small" data-testid="reduction-next">The reduction is switched off at this site.</p>
        <p v-else-if="site.nextRun" class="text-muted small" data-testid="reduction-next">Next run: {{ formatUtc(site.nextRun) }}</p>
      </template>
      <p v-if="nights?.length === 0" class="text-muted small">No nights yet.</p>

      <div v-if="nights?.length" class="pyobs-card py-0 overflow-hidden">
        <RouterLink
          v-for="(n, i) in nights"
          :key="n.id"
          :to="path(n)"
          :replace="split"
          data-entry
          :aria-current="isOpen(n) ? 'page' : undefined"
          class="entry d-flex align-items-center gap-2 py-2 text-reset text-decoration-none"
          :class="{ 'border-top': i > 0 }"
          style="min-height: 56px"
          data-testid="reduction-night"
        >
          <div class="flex-grow-1" style="min-width: 0">
            <div class="d-flex align-items-center gap-2">
              <span class="flex-grow-1">{{ nightText(n.date, true) }}</span>
              <span class="badge" :class="`text-bg-${statusTone(n.status)}`">{{ statusLabel(n.status) }}</span>
            </div>
            <div class="small text-muted d-flex flex-wrap column-gap-2">
              <span v-if="details(n)">{{ details(n) }}</span>
              <span v-for="p in problems(n)" :key="p.text" :class="`text-${p.tone}`">{{ p.text }}</span>
            </div>
          </div>
          <i class="bi bi-chevron-right text-secondary"></i>
        </RouterLink>
      </div>
      <button
        v-if="nights?.length && read < count"
        type="button"
        class="btn btn-outline-secondary w-100 mt-3 target"
        :disabled="loading"
        data-testid="reduction-more"
        @click="load(true)"
      >
        {{ loading ? 'Loading…' : 'Older nights' }}
      </button>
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

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BackButton from '@/components/BackButton.vue'
import LogLines from '@/components/admin/LogLines.vue'
import ServiceProblem from '@/components/portal/ServiceProblem.vue'
import { useAfterSignIn } from '@/composables/useAfterSignIn'
import { useBreakpoint } from '@/composables/useBreakpoint'
import { pipelineOf } from '@/composables/useReduction'
import { useSites } from '@/composables/useSites'
import { exposureText } from '@/features/archive/api'
import type { TaskError } from '@/features/portal/api'
import { formatUtc } from '@/features/portal/observations'
import { lengthText } from '@/features/portal/timeline'
import { fetchLog, fetchNight, type Master, type NightDetails, type RunLog } from '@/features/reduction/api'
import { openNight } from '@/features/reduction/openNight'
import { byDeviation, foldRepeats, framesText, isActive, nightText, problems, statusLabel, statusTone } from '@/features/reduction/text'
import { goUp } from '@/utils/navigateBack'

// One attempt to reduce a night: what went wrong first, then the master frames and the log. Read-only.
// In wide windows next to the list, which has the way back then (SiteSplit.vue).
const REFRESH_MS = 30_000
const route = useRoute()
const router = useRouter()
const domain = String(route.params.domain)
const base = `/reduction/${encodeURIComponent(domain)}`
const siteName = computed(() => useSites().getSite(domain).site?.name ?? domain)
const id = computed(() => Number(route.params.id))
const { layout } = useBreakpoint()
const screen = ref<HTMLElement | null>(null)

const night = ref<NightDetails | null>(null)
const error = ref<TaskError | null>(null)
const missing = ref(false)
const loading = ref(false)

const log = ref<RunLog | null>(null)
const logError = ref<TaskError | null>(null)
const logLoading = ref(false)
const logShown = ref<'warnings' | 'all' | null>(null)
const lines = computed(() => foldRepeats(log.value?.lines ?? []))

async function load(): Promise<void> {
  const wanted = id.value
  loading.value = true
  const pipeline = await pipelineOf(domain)
  const result = pipeline && (await fetchNight(pipeline.api, wanted))
  // Another attempt was opened in the meantime.
  if (wanted !== id.value) return
  loading.value = false
  missing.value = !pipeline
  if (!result) return
  error.value = result.ok ? null : result.error
  if (!result.ok) return
  night.value = result.value
  openNight.value = { domain, id: wanted, date: result.value.date }
}

async function showLog(which: 'warnings' | 'all'): Promise<void> {
  const wanted = id.value
  const same = logShown.value === which
  logShown.value = which
  if (!same) log.value = null
  logLoading.value = true
  const pipeline = await pipelineOf(domain)
  const result = pipeline && (await fetchLog(pipeline.api, wanted, which === 'warnings'))
  if (wanted !== id.value || logShown.value !== which) return
  logLoading.value = false
  if (!result) return
  logError.value = result.ok ? null : result.error
  if (result.ok) log.value = result.value
}

function refresh(): void {
  void load()
  if (logShown.value) void showLog(logShown.value)
}

useAfterSignIn(() => error.value?.kind === 'signedOut' || logError.value?.kind === 'signedOut', refresh)

// Another night, or another attempt of the same one, is the same page with another number.
watch(
  id,
  () => {
    if (!Number.isInteger(id.value)) return
    night.value = null
    error.value = null
    log.value = null
    logError.value = null
    logShown.value = null
    if (screen.value) screen.value.scrollTop = 0
    void load()
  },
  { immediate: true },
)
const timer = setInterval(() => {
  // Not the log: it would move while it is read.
  if (document.visibilityState === 'visible' && night.value && isActive(night.value.status)) void load()
}, REFRESH_MS)
onUnmounted(() => clearInterval(timer))

const percent = computed(() => {
  const f = night.value?.frames
  return f?.total ? Math.min(100, Math.round((100 * f.done) / f.total)) : 0
})
const masterText = (m: Master): string => [m.type, m.exposure ? exposureText(m.exposure) : '', m.binning, m.filter, m.instrument].filter(Boolean).join(' · ')
</script>

<template>
  <div ref="screen" class="screen text-light">
    <div class="mx-auto" style="max-width: 720px">
      <div class="d-flex align-items-center gap-2 mb-2">
        <BackButton v-if="layout !== 'split'" @click="goUp(router, base)" />
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">{{ night ? nightText(night.date, true) : 'Reduction' }} · {{ siteName }}</h1>
        <button type="button" class="btn btn-outline-secondary icon" aria-label="Refresh" :disabled="loading" @click="refresh"><i class="bi bi-arrow-clockwise"></i></button>
      </div>

      <p v-if="missing" class="text-muted small" data-testid="reduction-missing">{{ siteName }} has no pipeline for this app.</p>
      <ServiceProblem v-if="error" :error="error" service="pipeline" missing="The pipeline doesn't have this run." />
      <p v-else-if="loading && !night" class="text-muted small"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…</p>

      <template v-if="night">
        <div class="pyobs-card mb-3" data-testid="night-state">
          <div class="d-flex align-items-center gap-2">
            <span class="badge" :class="`text-bg-${statusTone(night.status)}`">{{ statusLabel(night.status) }}</span>
            <span>{{ framesText(night) }}</span>
          </div>
          <div v-if="night.status === 'RUNNING' && night.frames.total" class="progress mt-2" style="height: 6px" role="progressbar" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100" aria-label="Science frames">
            <div class="progress-bar" :style="{ width: `${percent}%` }"></div>
          </div>
          <div v-for="p in problems(night)" :key="p.text" class="small mt-1" :class="`text-${p.tone}`">{{ p.text }}</div>
          <div class="small text-muted mt-1">
            <template v-if="night.started">Started {{ formatUtc(night.started) }}</template>
            <template v-else>Not started</template>
            <template v-if="night.started && night.finished">, took {{ lengthText(night.finished - night.started) }}</template>
          </div>
        </div>

        <section v-if="night.failedFrames.length" class="pyobs-card py-0 mb-3" data-testid="night-failed">
          <h2 class="small text-danger py-2 mb-0">Failed frames ({{ night.failedFrames.length }})</h2>
          <div v-for="f in night.failedFrames" :key="f.name" class="border-top py-2 small text-break">
            <div>{{ f.name }}</div>
            <div class="text-muted">{{ f.error || 'No reason given.' }}</div>
          </div>
        </section>

        <section v-if="night.rejectedFrames.length" class="pyobs-card py-0 mb-3" data-testid="night-rejected">
          <h2 class="small text-warning py-2 mb-0">Rejected raw frames ({{ night.rejectedFrames.length }})</h2>
          <div v-for="f in night.rejectedFrames" :key="f.name" class="border-top py-2 small text-break">
            <div>{{ f.name }}</div>
            <div class="text-muted">{{ [f.reason, f.action].filter(Boolean).join(', ') }}</div>
          </div>
        </section>

        <section v-if="night.calibs.length" class="pyobs-card py-0 mb-3" data-testid="night-masters">
          <h2 class="small text-muted py-2 mb-0">Master frames ({{ night.calibs.length }})</h2>
          <div v-for="(m, i) in byDeviation(night.calibs)" :key="`${m.name}-${i}`" class="border-top py-2 small text-break">
            <div class="d-flex gap-2">
              <span class="flex-grow-1">{{ masterText(m) }}</span>
              <span v-if="m.deviates" class="badge text-bg-warning align-self-start">check</span>
            </div>
            <div class="text-muted">{{ m.name }}</div>
            <div v-if="m.check" :class="m.deviates ? 'text-warning' : 'text-muted'">{{ m.check }}</div>
          </div>
        </section>

        <section v-if="night.attempts.length" class="pyobs-card py-0 mb-3" data-testid="night-attempts">
          <h2 class="small text-muted py-2 mb-0">Other attempts of this night</h2>
          <RouterLink v-for="a in night.attempts" :key="a.id" :to="`${base}/${a.id}`" replace class="attempt border-top small">
            <span class="badge" :class="`text-bg-${statusTone(a.status)}`">{{ statusLabel(a.status) }}</span>
            <span class="flex-grow-1 text-muted">{{ a.started ? formatUtc(a.started) : 'Not started' }}</span>
            <i class="bi bi-chevron-right text-secondary"></i>
          </RouterLink>
        </section>

        <template v-if="night.started">
          <div class="d-flex align-items-center gap-2 mb-2">
            <h2 class="small text-muted mb-0 flex-grow-1">Log</h2>
            <button type="button" class="btn btn-outline-secondary btn-sm target" :class="{ active: logShown === 'warnings' }" :aria-pressed="logShown === 'warnings'" @click="showLog('warnings')">Warnings</button>
            <button type="button" class="btn btn-outline-secondary btn-sm target" :class="{ active: logShown === 'all' }" :aria-pressed="logShown === 'all'" @click="showLog('all')">All lines</button>
          </div>
          <ServiceProblem v-if="logShown && logError" :error="logError" service="pipeline" missing="The pipeline doesn't have this run." />
          <div v-else-if="logShown" class="panel rounded p-2" data-testid="night-log">
            <div v-if="logLoading && !log" class="text-muted">Loading…</div>
            <div v-else-if="lines.length === 0" class="text-muted">{{ logShown === 'warnings' ? 'No warnings.' : 'No lines.' }}</div>
            <template v-else>
              <div v-if="log?.truncated" class="text-muted mb-2">Only the end, the log is longer.</div>
              <LogLines :lines="lines" />
            </template>
          </div>
        </template>
      </template>
    </div>
  </div>
</template>

<style scoped>
.screen {
  height: 100vh;
  overflow: auto;
  padding: calc(0.5rem + env(safe-area-inset-top)) 0.5rem calc(0.5rem + env(safe-area-inset-bottom));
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
.border-top {
  border-color: #2d3035 !important;
}
.panel {
  background: #0b0c0e;
  font-family: var(--bs-font-monospace);
  font-size: 0.75rem;
}
.attempt {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 48px;
  color: inherit;
  text-decoration: none;
}
</style>

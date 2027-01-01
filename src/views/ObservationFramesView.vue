<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BackButton from '@/components/BackButton.vue'
import FrameRow from '@/components/portal/FrameRow.vue'
import ServiceProblem from '@/components/portal/ServiceProblem.vue'
import { useAfterSignIn } from '@/composables/useAfterSignIn'
import { useBreakpoint } from '@/composables/useBreakpoint'
import { useArchive } from '@/composables/useArchive'
import { portalAdapterOf } from '@/composables/usePortalAdapter'
import { useSites } from '@/composables/useSites'
import { framesOf, listFrames, type Frame, type Level } from '@/features/archive/api'
import { fetchObservation, fetchTask, type TaskError } from '@/features/portal/api'
import { formatUtc, stateLabel, stateTone, type Observation } from '@/features/portal/observations'
import { lengthText } from '@/features/portal/timeline'

// The frames of one observation in the archive. The observation comes from the portal, its frames are found by number, time
// and site. Read-only. In wide windows next to the list, which has the way back then (SiteSplit.vue).
const route = useRoute()
const router = useRouter()
const domain = String(route.params.domain)
const id = Number(route.params.id)
const base = `/portal/${encodeURIComponent(domain)}`
const siteName = computed(() => useSites().getSite(domain).site?.name ?? domain)
const { getArchive } = useArchive(domain)
const { layout } = useBreakpoint()

const obs = ref<Observation | null>(null)
const name = ref('')
type Part = { frames: Frame[]; count: number; read: number }
const parts = ref<Record<Level, Part> | null>(null)
const level = ref<Level>('reduced')
const part = computed(() => parts.value?.[level.value] ?? null)
const missing = ref<'portal' | 'archive' | null>(null)
const problem = ref<{ service: 'portal' | 'archive'; error: TaskError } | null>(null)
const loading = ref(false)
const moreFailed = ref(false)
// An answer to an earlier "refresh", or after the screen is gone, is thrown away.
let generation = 0
onUnmounted(() => generation++)

async function load(): Promise<void> {
  const started = ++generation
  loading.value = true
  problem.value = null
  moreFailed.value = false
  const failed = await read(started)
  if (started !== generation) return
  loading.value = false
  problem.value = failed
}

async function read(started: number): Promise<typeof problem.value> {
  const [portal, archive] = await Promise.all([portalAdapterOf(domain), getArchive()])
  missing.value = !portal ? 'portal' : !archive ? 'archive' : null
  if (!portal) return null
  const found = await fetchObservation(portal, id)
  if (started !== generation) return null
  if (!found.ok) return { service: 'portal', error: found.error }
  obs.value = found.value
  if (found.value.task && !name.value) {
    void fetchTask(portal, found.value.task).then((task) => {
      if (task.ok) name.value = task.value.name
    })
  }
  if (!archive) return null
  const filter = framesOf(found.value, archive.site)
  const [reduced, raw] = await Promise.all([listFrames(archive.api, filter, 'reduced'), listFrames(archive.api, filter, 'raw')])
  if (started !== generation) return null
  if (!reduced.ok) return { service: 'archive', error: reduced.error }
  if (!raw.ok) return { service: 'archive', error: raw.error }
  const first = parts.value === null
  const of = (page: typeof raw.value): Part => ({ frames: page.frames, count: page.count, read: page.size })
  parts.value = { reduced: of(reduced.value), raw: of(raw.value) }
  if (first || parts.value[level.value].count === 0) level.value = reduced.value.count > 0 ? 'reduced' : 'raw'
  return null
}

async function more(): Promise<void> {
  const started = generation
  const which = level.value
  const current = parts.value?.[which]
  const archive = await getArchive()
  if (!current || !archive || !obs.value) return
  loading.value = true
  const page = await listFrames(archive.api, framesOf(obs.value, archive.site), which, current.read)
  if (started !== generation || !parts.value) return
  loading.value = false
  moreFailed.value = !page.ok
  if (!page.ok) return
  const known = new Set(current.frames.map((f) => f.id))
  parts.value[which] = {
    frames: [...current.frames, ...page.value.frames.filter((f) => !known.has(f.id))],
    // An empty page: there is no more, whatever the number says.
    count: page.value.size ? page.value.count : current.read,
    read: current.read + page.value.size,
  }
}
onMounted(() => void load())
useAfterSignIn(() => problem.value?.error.kind === 'signedOut', () => void load())

const archiveApi = async () => (await getArchive())?.api ?? null
const title = computed(() => name.value || obs.value?.task || `Observation ${id}`)
function leave(): void {
  if (window.history.state?.back != null) router.back()
  else void router.replace(`${base}/observations`)
}
</script>

<template>
  <div class="screen text-light">
    <div class="mx-auto" style="max-width: 720px">
      <div class="d-flex align-items-center gap-2 mb-2">
        <BackButton v-if="layout !== 'split'" @click="leave" />
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">Frames · {{ title }}</h1>
        <button type="button" class="btn btn-outline-secondary icon" aria-label="Refresh" :disabled="loading" @click="load"><i class="bi bi-arrow-clockwise"></i></button>
      </div>

      <div v-if="obs" class="small mb-2" data-testid="frames-observation">
        <div>
          <span class="badge me-2" :class="`text-bg-${stateTone(obs.state)}`">{{ stateLabel(obs.state) }}</span>
          {{ formatUtc(obs.start) }}, {{ lengthText(obs.end - obs.start) }}
        </div>
        <div v-if="obs.failureReason" data-testid="failure-reason">Reason: {{ obs.failureReason }}</div>
        <div class="text-muted">{{ [siteName, obs.target, obs.obsnum].filter(Boolean).join(' · ') }}</div>
        <div v-if="!obs.obsnum" class="text-muted">Found by time only, frames of the observations before and after can be among them.</div>
        <a v-if="obs.archiveUrl" :href="obs.archiveUrl" target="_blank" rel="noopener noreferrer" class="d-inline-flex align-items-center target">Open in archive</a>
      </div>

      <p v-if="missing" class="text-muted small" data-testid="frames-missing">{{ siteName }} has no {{ missing }} for this app.</p>
      <ServiceProblem v-if="problem" :error="problem.error" :service="problem.service" missing="The portal doesn't have this observation, or your account may not see it." />
      <p v-else-if="loading && !parts" class="text-muted small"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…</p>

      <template v-if="parts && part">
        <p v-if="parts.raw.count + parts.reduced.count === 0" class="text-muted small" data-testid="frames-empty">No frames in the archive. They may not have arrived yet.</p>
        <template v-else>
          <div class="btn-group w-100 mb-2" role="group" aria-label="Frames">
            <button
              v-for="l in ['reduced', 'raw'] as const"
              :key="l"
              type="button"
              class="btn btn-sm target"
              :class="l === level ? 'btn-primary' : 'btn-outline-secondary'"
              :aria-pressed="l === level"
              @click="level = l"
            >
              {{ l === 'raw' ? 'Raw' : 'Reduced' }} ({{ parts[l].count }})
            </button>
          </div>
          <div class="pyobs-card py-0">
            <p v-if="part.count === 0" class="text-muted small my-2">{{ level === 'raw' ? 'No raw frames.' : 'Not reduced yet.' }}</p>
            <FrameRow v-for="(f, i) in part.frames" :key="f.id" :frame="f" :get-api="archiveApi" :class="{ line: i > 0 }" />
          </div>
          <button v-if="part.read < part.count" type="button" class="btn btn-outline-secondary w-100 mt-2 target" :disabled="loading" data-testid="frames-more" @click="more">
            More ({{ part.read }} of {{ part.count }})
          </button>
          <p v-if="moreFailed" class="text-warning small mt-1 mb-0">No answer from the archive. Try again.</p>
          <p class="text-muted small mt-2 mb-0">Times in UTC.</p>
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
.line {
  border-top: 1px solid #2d3035;
}
</style>

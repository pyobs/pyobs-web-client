<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import ConfirmChanges from '@/components/portal/ConfirmChanges.vue'
import type { PortalAdapter } from '@/features/portal/adapter'
import { cancelObservation, fetchFrames, listObservations, type TaskError } from '@/features/portal/api'
import {
  HISTORY_STATES,
  SCHEDULE_STATES,
  byStart,
  formatUtc,
  framesText,
  lastPage,
  mayHaveFrames,
  stateLabel,
  stateTone,
  type Observation,
} from '@/features/portal/observations'

// What the telescope will do for a task (the schedule: pending and running observations, a pending one can be
// canceled) and what it did (the history, newest first). Knows nothing of the app: it asks `getApi` for the adapter.
const props = defineProps<{ task: string; getApi: () => Promise<PortalAdapter | null>; testid: string; hasArchive?: boolean }>()
defineEmits<{ frames: [obs: Observation] }>()

type Which = 'schedule' | 'history'
const tab = ref<Which>('schedule')
type Part = { list: Observation[]; count: number; page: number; last: number; loading: boolean; loaded: boolean; error: string }
const blank = (): Part => ({ list: [], count: 0, page: 1, last: 1, loading: false, loaded: false, error: '' })
const parts = ref<Record<Which, Part>>({ schedule: blank(), history: blank() })
const part = computed(() => parts.value[tab.value])

const say = (error: TaskError): string => {
  if (error.kind === 'signedOut') return 'Your login has ended. Sign in again.'
  if (error.kind === 'noAccess') return 'Your account may not see these.'
  if (error.kind === 'timeout') return 'The portal did not answer in time.'
  return "The portal's answer could not be used."
}

async function load(which: Which, page?: number): Promise<void> {
  const p = parts.value[which]
  p.loading = true
  p.error = ''
  const api = await props.getApi()
  if (!api) {
    p.loading = false
    p.error = 'This site has no portal for this app.'
    return
  }
  const states = which === 'schedule' ? SCHEDULE_STATES : HISTORY_STATES
  const options = which === 'schedule' ? { endAfter: new Date().toISOString() } : {}
  let result = await listObservations(api, props.task, states, { ...options, page })
  // The newest of a long history are on the last page: go there first.
  if (which === 'history' && page === undefined && result.ok && result.value.hasNext) {
    result = await listObservations(api, props.task, states, { page: lastPage(result.value.count, result.value.size) })
    if (result.ok) p.page = lastPage(result.value.count, result.value.size)
  } else p.page = page ?? 1
  p.loading = false
  if (!result.ok) {
    p.error = say(result.error)
    return
  }
  p.list = byStart(result.value.observations, which === 'history')
  p.count = result.value.count
  p.last = Math.max(p.page, lastPage(result.value.count, result.value.size))
  p.loaded = true
}

function open(which: Which): void {
  tab.value = which
  if (!parts.value[which].loaded && !parts.value[which].loading) void load(which)
}
onMounted(() => void load('schedule'))

// Cancel: asks first, sends once, and looks at the portal afterwards instead of sending again.
const confirming = ref<number | null>(null)
const busy = ref<number | null>(null)
const notice = ref<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null)

async function cancel(obs: Observation): Promise<void> {
  confirming.value = null
  if (busy.value !== null) return
  busy.value = obs.id
  notice.value = null
  const api = await props.getApi()
  const result = api ? await cancelObservation(api, obs.id) : null
  busy.value = null
  if (!result) notice.value = { tone: 'danger', text: 'This site has no portal for this app.' }
  else if (result.ok) notice.value = { tone: 'success', text: 'Canceled.' }
  else if (result.error.kind === 'server' && result.error.status === 409) notice.value = { tone: 'warning', text: 'It is no longer pending (it may have started). This is what the portal has now.' }
  else if (result.error.kind === 'noAccess') notice.value = { tone: 'danger', text: result.error.message || 'Your account may not cancel this.' }
  else if (result.error.kind === 'notFound') notice.value = { tone: 'warning', text: 'The observation is gone.' }
  else if (result.error.kind === 'unknown') notice.value = { tone: 'warning', text: 'No clear answer from the portal. This is what it has now; check it before canceling again.' }
  else if (result.error.kind === 'signedOut') notice.value = { tone: 'danger', text: 'Your login has ended. Sign in again.' }
  else notice.value = { tone: 'danger', text: 'It could not be canceled.' }
  parts.value.schedule.loaded = false
  parts.value.history.loaded = false
  await load('schedule')
  if (tab.value === 'history') await load('history')
}

// The frames in the archive, asked for one observation at a time.
const frames = ref<Record<number, string>>({})
async function check(obs: Observation): Promise<void> {
  frames.value = { ...frames.value, [obs.id]: 'checking…' }
  const api = await props.getApi()
  const result = api ? await fetchFrames(api, obs.id) : null
  frames.value = { ...frames.value, [obs.id]: result?.ok ? framesText(result.value) : 'unavailable' }
}
</script>

<template>
  <div class="pyobs-card mb-3" :data-testid="testid">
    <div class="btn-group w-100 mb-3" role="group" aria-label="Observations">
      <button
        v-for="w in ['schedule', 'history'] as const"
        :key="w"
        type="button"
        class="btn"
        :class="tab === w ? 'btn-primary' : 'btn-outline-secondary'"
        style="min-height: 44px"
        :data-testid="`${testid}-tab-${w}`"
        @click="open(w)"
      >
        {{ w === 'schedule' ? 'Schedule' : 'History' }}
      </button>
    </div>

    <p v-if="part.loading && !part.loaded" class="text-muted small mb-0"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…</p>
    <p v-else-if="part.error" class="text-danger small mb-0" :data-testid="`${testid}-error`">{{ part.error }}</p>
    <p v-else-if="part.list.length === 0" class="text-muted small mb-0" :data-testid="`${testid}-empty`">
      {{ tab === 'schedule' ? 'Nothing is scheduled.' : 'Nothing was observed yet.' }}
    </p>

    <div v-for="obs in part.list" :key="obs.id" class="border-top pt-2 mt-2" :data-testid="`${testid}-row`">
      <div class="d-flex align-items-center gap-2">
        <span class="badge" :class="`text-bg-${stateTone(obs.state)}`">{{ stateLabel(obs.state) }}</span>
        <span class="small text-truncate flex-grow-1">{{ obs.target }}</span>
        <button
          v-if="obs.state === 'pending' && confirming !== obs.id"
          type="button"
          class="btn btn-outline-danger btn-sm"
          style="min-height: 44px"
          :disabled="busy !== null"
          :data-testid="`${testid}-cancel`"
          @click="confirming = obs.id"
        >
          <span v-if="busy === obs.id" class="spinner-border spinner-border-sm me-1" role="status"></span>Cancel
        </button>
      </div>
      <div class="small text-muted">{{ formatUtc(obs.start) }} to {{ formatUtc(obs.end) }}</div>
      <button
        v-if="hasArchive && mayHaveFrames(obs)"
        type="button"
        class="btn btn-outline-primary btn-sm my-1"
        style="min-height: 44px"
        :data-testid="`${testid}-frames`"
        @click="$emit('frames', obs)"
      >
        Frames
      </button>
      <div v-if="obs.archiveUrl" class="small">
        <a :href="obs.archiveUrl" target="_blank" rel="noopener noreferrer">Open in archive</a>
        <span v-if="frames[obs.id]" class="ms-2 text-muted">{{ frames[obs.id] }}</span>
        <button v-else type="button" class="btn btn-link btn-sm p-0 ms-2 align-baseline" :data-testid="`${testid}-check`" @click="check(obs)">check</button>
      </div>
      <ConfirmChanges
        v-if="confirming === obs.id"
        class="mt-2"
        title="Cancel this observation?"
        :changes="[{ label: formatUtc(obs.start), from: 'pending', to: 'canceled' }]"
        warning="The task may be scheduled again while it is active."
        @confirm="cancel(obs)"
        @cancel="confirming = null"
      />
    </div>

    <div v-if="tab === 'history' && part.loaded && part.last > 1" class="d-flex justify-content-between align-items-center mt-3 small text-muted">
      <button type="button" class="btn btn-outline-secondary btn-sm" style="min-height: 44px" :disabled="part.page <= 1 || part.loading" :data-testid="`${testid}-earlier`" @click="load('history', part.page - 1)">Earlier</button>
      <span>{{ part.count }} in all</span>
      <button type="button" class="btn btn-outline-secondary btn-sm" style="min-height: 44px" :disabled="part.page >= part.last || part.loading" :data-testid="`${testid}-newer`" @click="load('history', part.page + 1)">Newer</button>
    </div>

    <div v-if="notice" class="alert mt-3 mb-0 small" :class="`alert-${notice.tone}`" role="status" :data-testid="`${testid}-notice`">{{ notice.text }}</div>
  </div>
</template>

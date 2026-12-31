<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { App } from '@capacitor/app'
import BackButton from '@/components/BackButton.vue'
import AccountSection from '@/components/AccountSection.vue'
import NightTimeline from '@/components/portal/NightTimeline.vue'
import ObservationPanel from '@/components/portal/ObservationPanel.vue'
import { useBreakpoint } from '@/composables/useBreakpoint'
import { useKeycloak } from '@/composables/useKeycloak'
import { useArchive } from '@/composables/useArchive'
import { portalAdapterOf } from '@/composables/usePortalAdapter'
import { useSites } from '@/composables/useSites'
import { formatAge } from '@/features/admin/format'
import { isDate, nightLabel } from '@/features/portal/night'
import { mayHaveFrames, type Observation } from '@/features/portal/observations'
import { isShown, projectColor } from '@/features/portal/timeline'
import { createSchedule } from '@/features/portal/useSchedule'
import { leave } from '@/utils/navigateBack'
import { hasReservations, reservationsPath, siteHome } from '@/features/hub/siteNav'

// What the telescope of a site does in one night, as the portal knows it. Read-only. Needs a Keycloak login, not XMPP.
// The selected observation is below the timeline, in wide windows next to it. Its place there is kept free, so that the timeline doesn't change.
const route = useRoute()
const router = useRouter()
const domain = String(route.params.domain)
const base = `/portal/${encodeURIComponent(domain)}`
const { layout } = useBreakpoint()
const split = computed(() => layout.value === 'split')
const siteName = computed(() => useSites().getSite(domain).site?.name ?? domain)

const schedule = createSchedule({ getApi: () => portalAdapterOf(domain), date: isDate(route.query.night) ? route.query.night : null, hasReservations: () => hasReservations(useSites().getSite(domain).site) })
const { site, night, isTonight, observations, reservations, reservationsFailed, rest, restDate, names, projects, superuser, error, fetchedAt, loading, date } = schedule

const now = ref(Date.now())
let clockTimer: ReturnType<typeof setInterval> | undefined
let listener: { remove: () => Promise<void> } | undefined
let gone = false
onMounted(() => {
  schedule.start()
  clockTimer = setInterval(() => (now.value = Date.now()), 15_000)
  void App.addListener('appStateChange', ({ isActive }) => {
    now.value = Date.now()
    schedule.setPaused(!isActive)
  }).then((handle) => {
    if (gone) void handle.remove()
    else listener = handle
  })
})
onUnmounted(() => {
  gone = true
  schedule.stop()
  clearInterval(clockTimer)
  void listener?.remove()
})
watch(fetchedAt, () => (now.value = Date.now()))
watch(useKeycloak().status, (status) => {
  if (status === 'signedIn' && error.value?.kind === 'signedOut') schedule.reload()
})
// The night is part of the address, so that coming back from a task shows it again.
watch(date, (value) => {
  selected.value = null
  void router.replace({ query: value ? { night: value } : {} })
})

const nameOf = (o: Observation): string => names.value.get(o.task)?.name ?? (o.task || `Observation ${o.id}`)
const projectOf = (o: Observation): string => names.value.get(o.task)?.project ?? ''
const colorOf = (o: Observation): string => projectColor(projects.value.findIndex((p) => p.code === projectOf(o)))
const projectName = (o: Observation): string => projects.value.find((p) => p.code === projectOf(o))?.name || projectOf(o)

const shown = computed(() => observations.value.filter((o) => isShown(o, now.value)).sort((a, b) => a.start - b.start || a.id - b.id))
const selected = ref<number | null>(null)
const index = computed(() => shown.value.findIndex((o) => o.id === selected.value))
const current = computed(() => shown.value[index.value] ?? null)
const move = (by: number) => (selected.value = shown.value[index.value + by]?.id ?? selected.value)

const restText = computed(() => {
  const running = rest.value.filter((o) => o.state === 'in_progress')
  const list = running.length ? running : rest.value
  if (list.length === 0) return ''
  const text = [...new Set(list.map(nameOf))].join(', ')
  return running.length ? `Still running from last night: ${text}` : `Still planned from last night: ${text}`
})

function openTask(o: Observation): void {
  void router.push({ path: `${base}/tasks/${encodeURIComponent(o.task)}`, query: { schedule: date.value ?? 'tonight' } })
}
const { hasArchive } = useArchive(domain)
const problem = computed(() => {
  switch (error.value?.kind) {
    case 'noPortal':
      return `${siteName.value} has no portal for this app.`
    case 'noAccess':
      return `Your account has no access to the portal at ${siteName.value}.`
    case 'timeout':
      return 'The portal did not answer in time.'
    case 'unavailable':
      return 'No answer from the portal.'
    default:
      return "The portal's answer could not be used."
  }
})
</script>

<template>
  <div class="screen text-light" :class="{ split }">
    <div class="main d-flex flex-column">
      <header class="px-2 pb-2">
        <div class="d-flex align-items-center gap-2 mb-2">
          <BackButton @click="leave(router, siteHome(domain))" />
          <h1 class="h6 mb-0 flex-grow-1 text-truncate">Schedule · {{ siteName }}</h1>
          <button type="button" class="btn btn-outline-secondary icon" aria-label="Refresh" :disabled="loading" @click="schedule.reload()"><i class="bi bi-arrow-clockwise"></i></button>
        </div>
        <div v-if="night" class="d-flex align-items-center gap-2">
          <button type="button" class="btn btn-outline-secondary icon" aria-label="Previous night" @click="schedule.step(-1)"><i class="bi bi-chevron-left"></i></button>
          <div class="flex-grow-1 text-center small" data-testid="schedule-night">
            <div>{{ isTonight ? 'Tonight, ' : 'Night of ' }}{{ nightLabel(night) }}</div>
            <div class="text-muted">Times in UTC</div>
          </div>
          <button v-if="!isTonight" type="button" class="btn btn-outline-secondary btn-sm" style="min-height: 44px" data-testid="schedule-tonight" @click="schedule.show(null)">Tonight</button>
          <button type="button" class="btn btn-outline-secondary icon" aria-label="Next night" @click="schedule.step(1)"><i class="bi bi-chevron-right"></i></button>
        </div>
        <button v-if="restText" type="button" class="btn btn-outline-info btn-sm w-100 mt-2" style="min-height: 44px" data-testid="schedule-rest" @click="schedule.show(restDate)">{{ restText }}</button>
        <p v-if="superuser === false" class="text-muted small mb-0 mt-1">Only projects you can see.</p>
        <div v-if="error && error.kind === 'signedOut'" class="mt-2">
          <p class="text-muted small">Your login has ended. Sign in again to see the schedule.</p>
          <AccountSection :return-to="route.fullPath" />
        </div>
        <p v-else-if="error" class="text-warning small mb-0 mt-2" data-testid="schedule-error">
          {{ problem }}<template v-if="fetchedAt"> Last data {{ formatAge((now - fetchedAt) / 1000) }}.</template>
        </p>
        <p v-else-if="fetchedAt !== null && shown.length === 0 && reservations.length === 0 && !reservationsFailed" class="text-muted small mb-0 mt-2" data-testid="schedule-empty">Nothing planned or observed in this night.</p>
        <p v-else-if="fetchedAt === null" class="text-muted small mb-0 mt-2"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…</p>
        <p v-if="reservationsFailed && !error" class="text-warning small mb-0 mt-1" data-testid="schedule-reservations-failed">Reservations could not be loaded.</p>
      </header>

      <NightTimeline
        v-if="night && fetchedAt !== null"
        :key="night.date"
        :night="night"
        :site="site"
        :observations="shown"
        :now="now"
        :name-of="nameOf"
        :color-of="colorOf"
        :selected="selected"
        :complete="superuser === true && !reservationsFailed"
        :reservations="reservations"
        @select="(id) => (selected = selected === id ? null : id)"
        @reservation="router.push(reservationsPath(domain))"
      />
    </div>
    <div class="side">
      <ObservationPanel
        v-if="current"
        :beside="split"
        :obs="current"
        :name="nameOf(current)"
        :project="projectName(current)"
        :now="now"
        :has-previous="index > 0"
        :has-next="index < shown.length - 1"
        :has-frames="hasArchive && mayHaveFrames(current)"
        @previous="move(-1)"
        @next="move(1)"
        @close="selected = null"
        @task="openTask(current)"
        @frames="router.push(`${base}/observations/${current.id}/frames`)"
      />
      <p v-else-if="split && shown.length" class="hint text-muted" data-testid="schedule-hint">Choose an observation</p>
    </div>
  </div>
</template>

<style scoped>
.screen {
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
  padding-bottom: calc(env(safe-area-inset-bottom) + var(--site-nav, 0px));
  background-color: #111316;
}
.main,
.side {
  width: 100%;
  max-width: 720px;
  margin: 0 auto;
}
.main {
  flex: 1 1 0;
  min-height: 0;
  padding-top: calc(0.5rem + env(safe-area-inset-top));
}
/* The timeline keeps some of the height. */
.side {
  display: flex;
  flex: 0 1 auto;
  flex-direction: column;
  /* of the height below the status bar */
  max-height: calc(0.6 * (100% - 0.5rem - env(safe-area-inset-top)));
}
.split {
  flex-direction: row;
}
.split .main {
  max-width: none;
  min-width: 0;
}
.split .side {
  flex: none;
  width: 340px;
  max-height: none;
  padding-top: calc(0.5rem + env(safe-area-inset-top));
  border-left: 1px solid #2d3035;
}
.hint {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  margin: 0;
}
.icon {
  flex: none;
  width: 44px;
  height: 44px;
  padding: 0;
}
</style>

<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useSiteList } from '@/composables/useSiteList'
import { formatAge } from '@/features/admin/format'
import { isRunning } from '@/features/hub/portalApi'
import { hasWebcams } from '@/features/webcams/useWebcamEntry'
import { roofStatus, type RoofStatus } from '@/features/hub/roofApi'
import type { SiteCard } from '@/features/hub/useHub'
import type { SiteInfo } from '@/utils/siteInfo'
import { dayPhase, sunAltitude } from '@/utils/sun'

// A weather station that reported longer ago than this is shown as old, not as good or bad.
const WEATHER_STALE_S = 15 * 60

// A roof state that we last read longer ago than this is shown as unknown. A module publishes its state
// when it changes, so how old the value itself is says nothing (a roof that stays parked for a day is fine).
const ROOF_STALE_S = 10 * 60

// One site on the hub: module health, local time and day or night, and how old the data is.
const props = defineProps<{ card: SiteCard; site: SiteInfo | undefined; now: number }>()
const router = useRouter()
const { loginsOf } = useSiteList()

const name = computed(() => props.site?.name ?? props.card.domain)
const counts = computed(() => props.card.counts.value)
const error = computed(() => props.card.error.value)
const stale = computed(() => props.card.stale.value)
const age = computed(() => {
  const at = props.card.fetchedAt.value
  return at === null ? '' : formatAge((props.now - at) / 1000)
})
// The card's own message already covers a site where every host failed, so the hosts are listed only when some answered.
const unreadable = computed(() => (error.value ? [] : props.card.hosts.value.filter((h) => h.error !== null)))

// What is behind the "failed" count: host (only when the site has several) and module.
const failedModules = computed(() => {
  const hosts = props.card.hosts.value
  return hosts.flatMap((h) =>
    h.problems.map((p) => ({ key: `${h.name}/${p.name}`, host: hosts.length > 1 ? h.label : '', name: p.name, status: p.status })),
  )
})

const place = computed(() => {
  const location = props.site?.location
  if (!location) return null
  const date = new Date(props.now)
  let time = ''
  try {
    time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: location.timezone }).format(date)
  } catch {
    return null
  }
  const phase = dayPhase(sunAltitude({ latitudeDeg: location.latitude, longitudeDeg: location.longitude }, date))
  const icon = { day: 'bi-sun', twilight: 'bi-sunset', night: 'bi-moon-stars' }[phase]
  return { time, phase, icon }
})

function clock(ms: number): string {
  const zone = props.site?.location?.timezone
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', ...(zone ? { timeZone: zone } : {}) }).format(ms)
}

// The portal's running or next observation, in the site's time zone (the viewer's without a location).
const observationLine = computed<{ text: string; tone: 'muted' | 'warning' } | null>(() => {
  if (!props.card.hasPortal.value) return null
  const problem = props.card.portalError.value
  if (problem === 'noAccess') return { text: `No portal access for your account at ${name.value}.`, tone: 'warning' }
  // A login that has ended is said once, on the hub's sign-in card.
  if (problem === 'signedOut') return null
  const o = props.card.observation.value
  if (!o) return problem ? { text: 'Observation: no answer.', tone: 'muted' } : null
  const label = (part: { name: string | null; task: string }): string => part.name ?? part.task
  let text: string
  // What was cached can be old by now: it only counts as running while it is.
  if (o.current && isRunning(o.current, props.now)) text = `Now: ${label(o.current)} (until ${clock(o.current.end)})`
  else if (o.next) text = `Next: ${label(o.next)} at ${clock(o.next.start)}`
  // Non-superusers only see public projects and their own.
  else text = o.superuser === false ? 'None visible to you' : 'No observation planned'
  if (problem) text += ` (no answer, last data ${formatAge((props.now - o.at) / 1000)})`
  return { text, tone: 'muted' }
})

// The weather API's verdict, with how old it is (the station's own time, not when we asked) and, if the
// last attempt failed, how old what is shown is.
const weatherLine = computed<{ text: string; tone: 'good' | 'bad' | 'muted' } | null>(() => {
  if (!props.card.hasWeather.value) return null
  const w = props.card.weather.value
  const failed = props.card.weatherError.value
  if (!w) return failed ? { text: 'Weather: no answer.', tone: 'muted' } : null
  let text: string
  let tone: 'good' | 'bad' | 'muted'
  if (w.good === null) {
    text = 'Weather: no verdict'
    tone = 'muted'
  } else if (w.good) {
    text = 'Weather: good'
    tone = 'good'
  } else if (w.noData) {
    text = 'Weather: no data'
    tone = 'muted'
  } else {
    text = w.bad.length ? `Weather: bad (${w.bad.join(', ')})` : 'Weather: bad'
    tone = 'bad'
  }
  // A station that stopped reporting says nothing about the sky now.
  const reported = w.time ?? w.at
  const olds = (props.now - reported) / 1000
  const old = olds > WEATHER_STALE_S
  if (old) text += `, last reading ${formatAge(olds)}`
  if (failed) text += ` (no answer, last data ${formatAge((props.now - w.at) / 1000)})`
  return { text, tone: old ? 'muted' : tone }
})

// One line per roof module (with its name when the site has several). Closed is good, an error is bad,
// open and moving are plain, and a state that is missing or that we could not read lately says so, uncoloured.
const roofLines = computed(() => {
  const roofs = props.card.roofs.value
  return roofs.map((r) => {
    const olds = (props.now - r.at) / 1000
    const status: RoofStatus = r.motion === null || olds > ROOF_STALE_S ? 'unknown' : roofStatus(r.motion)
    const tone = { closed: 'text-success', open: 'text-warning', moving: 'text-light', error: 'text-danger', unknown: 'text-muted' }[status]
    const label = roofs.length > 1 ? `Roof ${r.name}` : 'Roof'
    const text = status === 'unknown' ? `${label}: unknown (${formatAge(olds)})` : `${label}: ${status}`
    return { key: `${r.host}/${r.name}`, text, tone }
  })
})

const canConnect = computed(() => loginsOf(props.card.domain).length > 0)

function open(): void {
  void router.push(`/admin/${encodeURIComponent(props.card.domain)}`)
}

function openTasks(): void {
  void router.push(`/portal/${encodeURIComponent(props.card.domain)}`)
}

function openSchedule(): void {
  void router.push(`/portal/${encodeURIComponent(props.card.domain)}/schedule`)
}

function openWeather(): void {
  void router.push(`/site-weather/${encodeURIComponent(props.card.domain)}`)
}

const webcams = computed(() => hasWebcams(props.card.domain))
function openWebcams(): void {
  void router.push(`/webcams/${encodeURIComponent(props.card.domain)}`)
}

// Connects with the site's most recently used XMPP login (the first one); the login screen takes the
// saved password or asks for it.
function connect(): void {
  const login = loginsOf(props.card.domain)[0]
  void router.push(login ? { name: 'login', query: { connect: login.jid } } : { name: 'login' })
}

const message = computed(() => {
  switch (error.value?.kind) {
    case 'forbidden':
      return `No admin access for your account at ${name.value}.`
    case 'signedOut':
      return 'Sign in to see this site.'
    // The site file names an admin service, so nothing answering is the likelier reason than none.
    case 'unavailable':
    case 'timeout':
      return 'No answer.'
    case 'server':
      return error.value.message || `Server error ${error.value.status}`
    default:
      return ''
  }
})
</script>

<template>
  <div
    class="pyobs-card h-100 d-flex flex-column gap-2"
    :class="{ 'opacity-50': stale && counts }"
    style="cursor: pointer"
    role="button"
    :data-testid="`hub-card-${card.domain}`"
    @click="open"
  >
    <div class="d-flex align-items-baseline gap-2">
      <h2 class="h6 mb-0 flex-grow-1 text-truncate">{{ name }}</h2>
      <span v-if="place" class="text-light small text-nowrap" :title="place.phase">
        <i class="bi me-1" :class="place.icon"></i>{{ place.time }}
        <span class="text-muted">{{ place.phase }}</span>
      </span>
    </div>

    <div v-if="counts" class="d-flex flex-wrap align-items-baseline gap-2 small">
      <span v-if="counts.problems" class="text-danger">{{ counts.problems }} failed</span>
      <span class="text-success">{{ counts.running }} running</span>
      <span class="text-secondary">{{ counts.stopped }} stopped</span>
    </div>
    <p v-else-if="card.loading.value && !error" class="text-muted small mb-0">
      <span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…
    </p>
    <ul v-if="failedModules.length" class="list-unstyled small mb-0" data-testid="hub-failed-list">
      <li v-for="m in failedModules" :key="m.key" class="text-danger text-truncate">
        <span v-if="m.host" class="text-muted">{{ m.host }}: </span>{{ m.name }}
        <span class="text-muted">({{ m.status }})</span>
      </li>
    </ul>

    <p v-if="message" class="small mb-0" :class="error?.kind === 'forbidden' ? 'text-warning' : 'text-muted'">
      {{ message }}<span v-if="counts && age"> Last data {{ age }}.</span>
    </p>
    <p v-for="host in unreadable" :key="host.name" class="small text-warning mb-0">
      {{ host.label }}: no answer<span v-if="host.at"> (last data {{ formatAge((now - host.at) / 1000) }})</span>
    </p>

    <p v-if="observationLine" class="small mb-0" :class="observationLine.tone === 'warning' ? 'text-warning' : 'text-light'">
      <i class="bi bi-binoculars me-1 text-secondary"></i>{{ observationLine.text }}
    </p>

    <button
      v-if="weatherLine"
      type="button"
      class="weather small"
      :class="{ 'text-success': weatherLine.tone === 'good', 'text-danger': weatherLine.tone === 'bad', 'text-light': weatherLine.tone === 'muted' }"
      data-testid="hub-weather"
      @click.stop="openWeather"
    >
      <i class="bi bi-cloud-sun me-1 text-secondary"></i>{{ weatherLine.text }}<i class="bi bi-chevron-right ms-1 text-secondary"></i>
    </button>

    <p v-for="roof in roofLines" :key="roof.key" class="small mb-0" :class="roof.tone" data-testid="hub-roof">
      <i class="bi bi-house-door me-1 text-secondary"></i>{{ roof.text }}
    </p>

    <div v-if="age && !message" class="text-muted small mt-auto pt-1">updated {{ age }}</div>
    <div class="d-flex flex-wrap justify-content-end gap-2" :class="{ 'mt-auto pt-1': !age || message }">
      <button
        v-if="card.hasPortal.value"
        type="button"
        class="btn btn-outline-secondary btn-sm"
        data-testid="hub-schedule"
        @click.stop="openSchedule"
      >
        Schedule
      </button>
      <button
        v-if="card.hasPortal.value"
        type="button"
        class="btn btn-outline-secondary btn-sm"
        data-testid="hub-tasks"
        @click.stop="openTasks"
      >
        Tasks
      </button>
      <button v-if="webcams" type="button" class="btn btn-outline-secondary btn-sm" data-testid="hub-webcams" @click.stop="openWebcams">
        Webcams
      </button>
      <button v-if="canConnect" type="button" class="btn btn-outline-secondary btn-sm" @click.stop="connect">
        Connect
      </button>
    </div>
  </div>
</template>

<style scoped>
/* 44 px to tap, without pushing the lines above and below apart. */
.weather {
  min-height: 44px;
  margin: -0.7rem 0;
  padding: 0;
  border: 0;
  background: none;
  text-align: left;
}
</style>

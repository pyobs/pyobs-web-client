<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { App } from '@capacitor/app'
import VerdictBar from '@/components/weather/VerdictBar.vue'
import WeatherChart from '@/components/weather/WeatherChart.vue'
import WeatherValues from '@/components/weather/WeatherValues.vue'
import { useSites } from '@/composables/useSites'
import { formatAge } from '@/features/admin/format'
import { weatherApiOf } from '@/features/weather/api'
import { useSiteWeather } from '@/features/weather/useSiteWeather'
import { PERIODS, dateText, decidingLimits, loadPeriod, savePeriod, typesOf, valueRows, verdictOf } from '@/features/weather/weather'
import { leave } from '@/utils/navigateBack'
import { siteHome } from '@/features/hub/siteNav'

// Current and recent weather of a site from its pyobs-weather, a public API: no login, and no token goes there. (The
// weather tab of a module, over XMPP, is WeatherView.vue.)
const route = useRoute()
const router = useRouter()
const domain = String(route.params.domain)
const { getSite, refreshStale } = useSites()
const site = computed(() => getSite(domain).site)
const siteName = computed(() => site.value?.name ?? domain)
const api = computed(() => weatherApiOf(site.value))

const paused = ref(false)
const { config, current, sensors, verdicts, readAt, failed } = useSiteWeather(api, paused)

const hours = ref(loadPeriod(domain))
watch(hours, (value) => savePeriod(domain, value))

const looked = ref(false)
const now = ref(Date.now())
// The charts move on once a minute, not every second.
const minute = computed(() => Math.floor(now.value / 60_000) * 60_000)
let clock: ReturnType<typeof setInterval> | undefined
let listener: { remove: () => Promise<void> } | undefined
let gone = false
onMounted(() => {
  void refreshStale(domain).then(() => (looked.value = true))
  clock = setInterval(() => (now.value = Date.now()), 1000)
  void App.addListener('appStateChange', ({ isActive }) => {
    now.value = Date.now()
    paused.value = !isActive
  }).then((handle) => {
    if (gone) void handle.remove()
    else listener = handle
  })
})
onUnmounted(() => {
  gone = true
  clearInterval(clock)
  void listener?.remove()
})

const verdict = computed(() => current.value && verdictOf(current.value, sensors.value, config.value, verdicts.value))
const verdictColor = computed(() => ({ good: 'text-success', bad: 'text-danger', noData: 'text-light', unknown: 'text-light' })[verdict.value?.kind ?? 'unknown'])
const rows = computed(() => valueRows(config.value, current.value, sensors.value))
const plots = computed(() => typesOf(config.value, sensors.value, 'plots').map((type) => ({ type, limits: decidingLimits(sensors.value, type.code) ?? [] })))
const age = computed(() => (readAt.value === null ? '' : formatAge((now.value - readAt.value) / 1000)))

const goBack = (): void => leave(router, siteHome(domain))
</script>

<template>
  <div class="screen text-light">
    <div class="wide mx-auto">
      <div class="d-flex align-items-center gap-2 mb-2">
        <button type="button" class="btn btn-outline-secondary btn-sm target" @click="goBack">Back</button>
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">Weather · {{ siteName }}</h1>
      </div>
      <p v-if="!api && looked" class="text-muted small" data-testid="weather-none">{{ siteName }} has no weather service.</p>
      <p v-else-if="!current && failed" class="text-warning small" data-testid="weather-failed">No answer from the weather service. Trying again.</p>
      <p v-else-if="!current || !verdict" class="text-muted small"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…</p>
      <div v-else class="parts">
        <div class="d-flex flex-column gap-2">
          <div class="pyobs-card" data-testid="weather-verdict">
            <div class="d-flex align-items-baseline gap-2">
              <strong class="fs-5" :class="verdictColor">{{ verdict.title }}</strong>
              <span v-if="verdict.since !== null" class="small text-muted">since {{ dateText(verdict.since, now) }}</span>
              <span class="ms-auto small text-nowrap" :class="failed ? 'text-warning' : 'text-muted'">{{ failed ? 'No answer, ' : '' }}{{ age }}</span>
            </div>
            <div v-for="r in verdict.reasons" :key="r" class="small">{{ r }}</div>
          </div>
          <WeatherValues :rows="rows" />
        </div>
        <div class="d-flex flex-column gap-2" style="min-width: 0">
          <div class="btn-group" role="group" aria-label="Period">
            <button
              v-for="h in PERIODS"
              :key="h"
              type="button"
              class="btn btn-sm target"
              :class="h === hours ? 'btn-primary' : 'btn-outline-secondary'"
              :aria-pressed="h === hours"
              @click="hours = h"
            >
              {{ h }} h
            </button>
          </div>
          <VerdictBar v-if="verdicts" class="pyobs-card" :verdicts="verdicts" :from="minute - hours * 3_600_000" :to="minute" />
          <WeatherChart
            v-for="p in plots"
            :key="p.type.code"
            :api="api ?? ''"
            :type="p.type"
            :limits="p.limits"
            :sun="verdicts?.sun ?? []"
            :hours="hours"
            :now="minute"
            :paused="paused"
          />
          <p class="small text-muted mb-0">Times in UT.</p>
        </div>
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
.wide {
  max-width: 1400px;
}
.target {
  min-height: 44px;
}
.parts {
  display: grid;
  gap: 0.75rem;
  grid-template-columns: minmax(0, 1fr);
}
@media (min-width: 992px) {
  .parts {
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
    align-items: start;
  }
}
</style>

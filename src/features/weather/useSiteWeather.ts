import { onUnmounted, ref, shallowRef, watch, type Ref } from 'vue'
import { fetchConfig, fetchCurrent, fetchSensors, fetchVerdicts, type Config, type Current, type StationSensor, type Verdicts } from './api'
import { createPoll } from './poll'

// What the weather page shows of a site besides the charts, kept up to date. What was read stays when the next answer
// is missing. `api` is null as long as the site file isn't known.

const VALUES_MS = 30_000
const VERDICTS_MS = 5 * 60_000

export function useSiteWeather(api: Ref<string | null>, paused: Ref<boolean>) {
  const config = shallowRef<Config | null>(null)
  const current = shallowRef<Current | null>(null)
  const sensors = shallowRef<StationSensor[]>([])
  const verdicts = shallowRef<Verdicts | null>(null)
  // When the verdict and the values were read last, and whether the last attempt gave none.
  const readAt = ref<number | null>(null)
  const failed = ref(false)

  const values = createPoll(async () => {
    if (!api.value) return true
    // Names and order: once is enough. Without them the page takes those of the sensors.
    const [c, s, names] = await Promise.all([fetchCurrent(api.value), fetchSensors(api.value), config.value ?? fetchConfig(api.value)])
    config.value = names
    if (s) sensors.value = s
    if (c) {
      const turned = current.value !== null && current.value.good !== c.good
      current.value = c
      readAt.value = Date.now()
      if (turned) changes.now()
    }
    failed.value = !c || !s
    return !failed.value
  }, VALUES_MS)
  const changes = createPoll(async () => {
    if (!api.value) return true
    const v = await fetchVerdicts(api.value)
    if (v) verdicts.value = v
    return v !== null
  }, VERDICTS_MS)
  const all = [values, changes]

  watch(paused, (value) => all.forEach((p) => p.setPaused(value)), { immediate: true })
  watch(api, (value) => value && all.forEach((p) => p.start()), { immediate: true })
  onUnmounted(() => all.forEach((p) => p.stop()))

  return { config, current, sensors, verdicts, readAt, failed }
}

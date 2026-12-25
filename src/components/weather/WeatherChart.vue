<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import SvgChart from '@/components/SvgChart.vue'
import { fetchHistory, type Limit, type Point, type SensorType, type StationHistory } from '@/features/weather/api'
import { createPoll } from '@/features/weather/poll'
import { mergeHistory, newestOf, weatherChart } from '@/features/weather/weather'

// One sensor type over the chosen time. Nothing is asked before it is on the screen, afterwards only what is new.
const props = defineProps<{ api: string; type: SensorType; limits: Limit[]; sun: Point[]; hours: number; now: number; paused: boolean }>()

const HOUR = 3_600_000
const INTERVAL = 5 * 60_000
// Asked for again with every step: a station can report late.
const OVERLAP = 3 * INTERVAL

const history = shallowRef<StationHistory[]>([])
// How far back the history reaches. Null: nothing read yet.
const reaches = ref<number | null>(null)
const failed = ref(false)

async function read(): Promise<boolean> {
  const end = Date.now()
  const from = end - props.hours * HOUR
  const newest = newestOf(history.value)
  const enough = reaches.value !== null && reaches.value <= from + INTERVAL
  const start = enough && newest !== null ? Math.max(from, newest - OVERLAP) : from
  const answer = await fetchHistory(props.api, props.type.code, start, end)
  failed.value = answer === null
  if (!answer) return false
  const keep = enough ? (reaches.value as number) : from
  history.value = mergeHistory(history.value, answer, Math.max(keep, end - 24 * HOUR))
  reaches.value = keep
  return true
}
const poll = createPoll(read, INTERVAL, true)

const box = ref<HTMLElement | null>(null)
const seen = ref(false)
let observer: IntersectionObserver | undefined
onMounted(() => {
  poll.start()
  if (typeof IntersectionObserver === 'undefined') seen.value = true
  else if (box.value) {
    observer = new IntersectionObserver((entries) => (seen.value = entries[entries.length - 1]?.isIntersecting ?? false), { rootMargin: '150px' })
    observer.observe(box.value)
  }
})
onUnmounted(() => {
  observer?.disconnect()
  poll.stop()
})
watch([seen, () => props.paused], () => poll.setPaused(!seen.value || props.paused), { immediate: true })
watch(
  () => props.hours,
  (hours) => {
    if (reaches.value === null || reaches.value > Date.now() - hours * HOUR + INTERVAL) poll.now()
  },
)

const width = ref(320)
const spec = computed(() => weatherChart(props.type, history.value, props.limits, props.sun, props.now - props.hours * HOUR, props.now, width.value < 500))
</script>

<template>
  <section ref="box" class="pyobs-card" :aria-label="type.name" data-testid="weather-chart">
    <h2 class="h6 mb-2">
      {{ type.name }} <span v-if="type.unit && type.unit !== '0/1'" class="text-muted fw-normal small">{{ type.unit }}</span>
      <span v-if="failed && spec" class="text-warning fw-normal small ms-2">No answer</span>
    </h2>
    <SvgChart
      v-if="spec"
      :spec="spec"
      :title="`${type.name} of the last ${hours} hours`"
      :height="170"
      :margins="{ left: 34, right: 18, top: 6, bottom: 20 }"
      :testid="`weather-chart-${type.code}`"
      @width="width = $event"
    />
    <p v-else-if="reaches !== null" class="small text-muted mb-0" data-testid="weather-chart-empty">No data in the last {{ hours }} hours.</p>
    <p v-else-if="failed" class="small text-warning mb-0">No answer.</p>
    <div v-else class="small text-muted" style="height: 220px"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…</div>
  </section>
</template>

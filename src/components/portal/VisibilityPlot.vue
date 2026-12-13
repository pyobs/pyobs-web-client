<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import SvgChart from '@/components/portal/SvgChart.vue'
import type { PortalAdapter } from '@/features/portal/adapter'
import { fetchVisibility } from '@/features/portal/api'
import { nightSpec, yearSpec, type Visibility } from '@/features/portal/visibility'

// How well a position can be observed from the site of the portal: tonight, and through the year. Closed until opened,
// so the portal computes nothing for a task page nobody looks at it on. Asks again when the position changes.
const props = defineProps<{ ra: number | null; dec: number | null; getApi: () => Promise<PortalAdapter | null>; testid: string; debounceMs?: number }>()

const open = ref(false)
const loading = ref(false)
const error = ref('')
const data = ref<{ key: string; visibility: Visibility; now: number } | null>(null)
const narrow = ref(true)
const key = computed(() => (props.ra === null || props.dec === null ? '' : `${props.ra},${props.dec}`))

let timer: ReturnType<typeof setTimeout> | undefined
let round = 0
async function load(): Promise<void> {
  const mine = ++round
  const ra = props.ra
  const dec = props.dec
  if (ra === null || dec === null) return
  loading.value = true
  error.value = ''
  const api = await props.getApi()
  const result = api ? await fetchVisibility(api, ra, dec) : null
  if (mine !== round) return
  loading.value = false
  if (!result) error.value = 'This site has no portal for this app.'
  else if (result.ok) data.value = { key: `${ra},${dec}`, visibility: result.value, now: Date.now() }
  else if (result.error.kind === 'invalid') error.value = result.error.fields.error?.[0] ?? 'The portal did not accept the position.'
  else if (result.error.kind === 'signedOut') error.value = 'Your login has ended. Sign in again.'
  else if (result.error.kind === 'noAccess') error.value = 'Your account may not see this.'
  else if (result.error.kind === 'timeout') error.value = 'The portal did not answer in time.'
  else error.value = 'The portal could not work out the visibility.'
}

watch(
  [open, key],
  () => {
    clearTimeout(timer)
    if (!open.value || !key.value || data.value?.key === key.value) return
    timer = setTimeout(() => void load(), props.debounceMs ?? 400)
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  clearTimeout(timer)
  round++
})

const shown = computed(() => (data.value && data.value.key === key.value ? data.value : null))
const night = computed(() => (shown.value ? nightSpec(shown.value.visibility.night, shown.value.now) : null))
const year = computed(() => (shown.value ? yearSpec(shown.value.visibility.year, shown.value.now, narrow.value) : null))
</script>

<template>
  <div class="pyobs-card mb-3" :data-testid="testid">
    <button
      type="button"
      class="btn btn-outline-secondary w-100 text-start d-flex align-items-center"
      style="min-height: 44px"
      :aria-expanded="open"
      :data-testid="`${testid}-toggle`"
      @click="open = !open"
    >
      <span class="flex-grow-1">Visibility</span>
      <i class="bi" :class="open ? 'bi-chevron-up' : 'bi-chevron-down'"></i>
    </button>
    <div v-if="open" class="mt-3">
      <p v-if="!key" class="small text-muted mb-0" :data-testid="`${testid}-needs`">The target needs an RA and a Dec for this.</p>
      <p v-else-if="error" class="small text-danger mb-0" :data-testid="`${testid}-error`">{{ error }}</p>
      <p v-else-if="!shown" class="small text-muted mb-0"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Working it out…</p>
      <template v-else-if="night && year">
        <h2 class="h6">Tonight <span class="text-muted fw-normal small">elevation, airmass on the right, UTC, dark time shaded</span></h2>
        <SvgChart :spec="night" title="Elevation of the target and the moon tonight" :testid="`${testid}-night`" />
        <h2 class="h6 mt-3">Through the year <span class="text-muted fw-normal small">elevation in the middle of the dark time</span></h2>
        <SvgChart :spec="year" title="Elevation of the target through the year" :testid="`${testid}-year`" @width="narrow = $event < 420" />
      </template>
    </div>
  </div>
</template>

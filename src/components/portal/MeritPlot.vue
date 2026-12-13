<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import SvgChart from '@/components/portal/SvgChart.vue'
import type { PortalAdapter } from '@/features/portal/adapter'
import { fetchMeritPlot } from '@/features/portal/api'
import { meritSpec, plotWarnings, type MeritPlot } from '@/features/portal/meritPlot'

// Which constraints pass and what the merits are worth through the next 24 hours for a task body, as the portal works it
// out. Closed until opened (the portal evaluates everything at 288 times), asks again when the body changes. A null
// body is not enough to plot yet; `hint` says what is plotted (the stored task, or the draft).
const props = defineProps<{
  body: Record<string, unknown> | null
  getApi: () => Promise<PortalAdapter | null>
  testid: string
  hint?: string
  missing?: string
  debounceMs?: number
}>()

const open = ref(false)
const loading = ref(false)
const error = ref('')
const data = ref<{ key: string; plot: MeritPlot; now: number } | null>(null)
const key = computed(() => (props.body ? JSON.stringify(props.body) : ''))

let timer: ReturnType<typeof setTimeout> | undefined
let round = 0
async function load(): Promise<void> {
  const mine = ++round
  const body = props.body
  if (!body) return
  const asked = JSON.stringify(body)
  loading.value = true
  error.value = ''
  const api = await props.getApi()
  const result = api ? await fetchMeritPlot(api, body) : null
  if (mine !== round) return
  loading.value = false
  if (!result) error.value = 'This site has no portal for this app.'
  else if (result.ok) data.value = { key: asked, plot: result.value, now: Date.now() }
  else if (result.error.kind === 'invalid') error.value = result.error.fields.error?.[0] ?? Object.values(result.error.fields).flat()[0] ?? 'The portal did not accept the task.'
  else if (result.error.kind === 'signedOut') error.value = 'Your login has ended. Sign in again.'
  else if (result.error.kind === 'noAccess') error.value = 'Your account may not see this.'
  else if (result.error.kind === 'unknown' || result.error.kind === 'timeout') error.value = 'The portal did not answer in time.'
  else error.value = 'The portal could not work out the plot.'
}

// 800 ms after the last change, like the portal's editor: a draft changes with every key.
watch(
  [open, key],
  () => {
    clearTimeout(timer)
    if (!open.value || !key.value || data.value?.key === key.value) return
    timer = setTimeout(() => void load(), props.debounceMs ?? 800)
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  clearTimeout(timer)
  round++
})

const shown = computed(() => (data.value && data.value.key === key.value ? data.value : null))
const spec = computed(() => (shown.value ? meritSpec(shown.value.plot, shown.value.now) : null))
const warnings = computed(() => (shown.value ? plotWarnings(shown.value.plot) : []))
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
      <span class="flex-grow-1">Merit plot</span>
      <i class="bi" :class="open ? 'bi-chevron-up' : 'bi-chevron-down'"></i>
    </button>
    <div v-if="open" class="mt-3">
      <p v-if="!key" class="small text-muted mb-0" :data-testid="`${testid}-needs`">{{ missing ?? 'There is not enough yet to plot.' }}</p>
      <p v-else-if="error" class="small text-danger mb-0" :data-testid="`${testid}-error`">{{ error }}</p>
      <p v-else-if="!shown" class="small text-muted mb-0"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Working it out…</p>
      <template v-else-if="spec">
        <p class="small text-muted mb-2">
          The next 24 hours, UTC, dark time shaded, red where the combined value is 0. {{ hint }}
        </p>
        <SvgChart :spec="spec" title="Constraints, merits and their product over the next 24 hours" :height="240" :testid="`${testid}-chart`" />
        <ul v-if="warnings.length" class="small text-warning ps-3 mt-2 mb-0" :data-testid="`${testid}-warnings`">
          <li v-for="w in warnings" :key="w">{{ w }}</li>
        </ul>
      </template>
    </div>
  </div>
</template>

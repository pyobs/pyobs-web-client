<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { DEFAULT_FIELD, SKY_FIELDS, SKY_PIXELS, skyUrl } from '@/features/portal/sky'

// A still image of the sky around the target (DSS2 colour from CDS), with a reticle on it. Closed until opened, so the
// position goes to CDS only when asked for, and it waits for typing to settle. It is an image only (no remote script),
// so nothing in the page can reach the login. No pan or zoom: pick a field of view instead.
const props = defineProps<{ ra: number; dec: number; testid: string; debounceMs?: number }>()

const open = ref(false)
const field = ref(DEFAULT_FIELD)
const failed = ref(false)
const loaded = ref(false)

// What is shown follows the position after a pause, not every key of a draft.
const settled = ref({ ra: props.ra, dec: props.dec })
let timer: ReturnType<typeof setTimeout> | undefined
watch(
  () => [props.ra, props.dec],
  () => {
    clearTimeout(timer)
    timer = setTimeout(() => (settled.value = { ra: props.ra, dec: props.dec }), props.debounceMs ?? 500)
  },
)
onBeforeUnmount(() => clearTimeout(timer))

const url = computed(() => skyUrl(settled.value.ra, settled.value.dec, field.value))
watch(url, () => {
  failed.value = false
  loaded.value = false
})
const size = SKY_PIXELS
const c = size / 2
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
      <span class="flex-grow-1">Sky image</span>
      <i class="bi" :class="open ? 'bi-chevron-up' : 'bi-chevron-down'"></i>
    </button>
    <div v-if="open" class="mt-3">
      <p v-if="!url" class="small text-muted mb-0" :data-testid="`${testid}-needs`">This position is not on the sky.</p>
      <template v-else>
        <label class="form-label small text-muted" :for="`${testid}-field`">Field of view</label>
        <select :id="`${testid}-field`" v-model.number="field" class="form-select mb-2" style="min-height: 44px" :data-testid="`${testid}-field`">
          <option v-for="f in SKY_FIELDS" :key="f.value" :value="f.value">{{ f.label }}</option>
        </select>
        <p v-if="failed" class="small text-danger mb-2" :data-testid="`${testid}-failed`">The image could not be loaded from CDS.</p>
        <p v-else-if="!loaded" class="small text-muted mb-2"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…</p>
        <svg
          :viewBox="`0 0 ${size} ${size}`"
          class="w-100 d-block"
          style="max-width: 560px; aspect-ratio: 1; background: #000"
          role="img"
          :aria-label="`DSS2 colour image of the sky around RA ${settled.ra}, Dec ${settled.dec}`"
          :data-testid="`${testid}-svg`"
        >
          <image :href="url" x="0" y="0" :width="size" :height="size" :data-testid="`${testid}-image`" @load="loaded = true" @error="failed = true" />
          <g stroke="rgba(255,80,80,0.95)" stroke-width="2" fill="none" :data-testid="`${testid}-reticle`">
            <line :x1="c - 34" :y1="c" :x2="c - 10" :y2="c" />
            <line :x1="c + 10" :y1="c" :x2="c + 34" :y2="c" />
            <line :x1="c" :y1="c - 34" :x2="c" :y2="c - 10" />
            <line :x1="c" :y1="c + 10" :x2="c" :y2="c + 34" />
          </g>
        </svg>
        <p class="small text-muted mt-2 mb-0">DSS2 colour from CDS Strasbourg. North up, east left. The position of the target is sent to CDS to get this image.</p>
      </template>
    </div>
  </div>
</template>

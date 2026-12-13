<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { DEFAULT_CHANNEL, SDO_CHANNELS, SDO_SIZE, markerAt, sdoUrl, type SolarOffset } from '@/features/portal/solar'

// The latest SDO image of the Sun with the target marked. Closed until opened, so nothing is fetched from NASA unasked.
// It is an image only (no remote script), so nothing in the page can reach the login.
const props = defineProps<{ offset: SolarOffset; testid: string }>()

const open = ref(false)
const channel = ref(DEFAULT_CHANNEL)
const failed = ref(false)
watch(channel, () => (failed.value = false))

const url = computed(() => sdoUrl(channel.value))
const marker = computed(() => markerAt(props.offset))
// Outside the image the marker is not drawn (the target is off the disk and the picture).
const inside = computed(() => marker.value.x >= 0 && marker.value.x <= SDO_SIZE && marker.value.y >= 0 && marker.value.y <= SDO_SIZE)
const fmt = (v: number): string => (Math.round(v * 10) / 10).toString()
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
      <span class="flex-grow-1">Sun image</span>
      <i class="bi" :class="open ? 'bi-chevron-up' : 'bi-chevron-down'"></i>
    </button>
    <div v-if="open" class="mt-3">
      <label class="form-label small text-muted" :for="`${testid}-channel`">Channel</label>
      <select :id="`${testid}-channel`" v-model="channel" class="form-select mb-2" style="min-height: 44px" :data-testid="`${testid}-channel`">
        <option v-for="c in SDO_CHANNELS" :key="c.value" :value="c.value">{{ c.label }}</option>
      </select>
      <p v-if="failed" class="small text-danger mb-2" :data-testid="`${testid}-failed`">The image could not be loaded from NASA.</p>
      <svg
        :viewBox="`0 0 ${SDO_SIZE} ${SDO_SIZE}`"
        class="w-100 d-block"
        style="max-width: 560px; aspect-ratio: 1; background: #000"
        role="img"
        :aria-label="`Sun, target at ${fmt(offset.tx)}, ${fmt(offset.ty)} arcsec from the centre`"
        :data-testid="`${testid}-svg`"
      >
        <image :href="url" x="0" y="0" :width="SDO_SIZE" :height="SDO_SIZE" :data-testid="`${testid}-image`" @error="failed = true" />
        <g v-if="inside" stroke="rgba(255,80,80,0.95)" stroke-width="3" fill="none" :data-testid="`${testid}-marker`">
          <line :x1="marker.x - 28" :y1="marker.y" :x2="marker.x + 28" :y2="marker.y" />
          <line :x1="marker.x" :y1="marker.y - 28" :x2="marker.x" :y2="marker.y + 28" />
          <circle :cx="marker.x" :cy="marker.y" r="14" />
        </g>
      </svg>
      <p class="small text-muted mt-2 mb-0">
        Solar north up, west right. Offset from the centre: {{ fmt(offset.tx) }}″, {{ fmt(offset.ty) }}″.
        <span v-if="!inside">The target is outside the image.</span>
      </p>
    </div>
  </div>
</template>

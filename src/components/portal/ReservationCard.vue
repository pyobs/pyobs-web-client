<script setup lang="ts">
import { computed } from 'vue'
import { clockIn, differs, momentText, otherRangeText, rangeText, type Phase, type Reservation } from '@/features/portal/reservations'

// One reservation in the list. The buttons go into the slot.
const props = defineProps<{ reservation: Reservation; phase: Phase; next: boolean; siteZone?: string }>()

const badge = computed(() => {
  switch (props.phase) {
    case 'now':
      return { text: 'Now', color: 'text-bg-warning' }
    case 'warmUp':
      return { text: 'Now: cameras warm up', color: 'text-bg-warning' }
    case 'future':
      return props.next ? { text: 'Next', color: 'text-bg-secondary' } : null
    default:
      return null
  }
})
const blocked = computed(() => {
  const { blockedStart, start } = props.reservation
  if (blockedStart >= start) return ''
  const text = momentText(blockedStart)
  return text.split(',')[0] === momentText(start).split(',')[0] ? clockIn(blockedStart) : text
})
</script>

<template>
  <div class="pyobs-card mb-2" :class="{ 'opacity-75': phase === 'past' }" :data-testid="`reservation-${reservation.id}`">
    <span v-if="badge" class="badge mb-1" :class="badge.color">{{ badge.text }}</span>
    <div class="text-light text-break">{{ reservation.reason }}</div>
    <div class="small">
      {{ rangeText(reservation.start, reservation.end) }}
      <span class="text-muted d-inline-block">({{ otherRangeText(reservation.start, reservation.end, 'UTC') }} UTC)</span>
    </div>
    <div v-if="siteZone && (differs(reservation.start, siteZone) || differs(reservation.end, siteZone))" class="small text-info" data-testid="reservation-site-time">
      At the telescope: {{ otherRangeText(reservation.start, reservation.end, siteZone) }}
    </div>
    <div class="small text-muted">
      {{ reservation.camerasUnplugged ? 'Cameras will be unplugged' : 'Cameras stay connected' }}<template v-if="blocked">, blocked from {{ blocked }}</template>
    </div>
    <div v-if="reservation.createdBy" class="small text-muted text-break">Reserved by {{ reservation.createdBy }}</div>
    <slot></slot>
  </div>
</template>

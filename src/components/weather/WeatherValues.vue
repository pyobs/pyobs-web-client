<script setup lang="ts">
import { ref } from 'vue'
import type { Tone, ValueRow } from '@/features/weather/weather'

// The current values, one line per sensor type. A tap shows the stations behind it.
defineProps<{ rows: ValueRow[] }>()

const open = ref(new Set<string>())
function toggle(code: string): void {
  const next = new Set(open.value)
  if (!next.delete(code)) next.add(code)
  open.value = next
}
const colors: Record<Tone, string> = { good: 'text-success', bad: 'text-danger', none: 'text-light' }
const color = (tone: Tone, text: string): string => (text === 'no data' ? 'text-muted' : colors[tone])
</script>

<template>
  <div class="pyobs-card py-1">
    <div v-for="(r, i) in rows" :key="r.code" :class="{ line: i > 0 }" data-testid="weather-value">
      <button type="button" class="row-button" :aria-expanded="open.has(r.code)" @click="toggle(r.code)">
        <span class="flex-grow-1 text-start">
          <span class="d-block">{{ r.name }}</span>
          <span v-if="r.limit" class="d-block small text-muted">{{ r.limit }}</span>
        </span>
        <span class="text-nowrap fw-semibold" :class="color(r.tone, r.text)">{{ r.text }}</span>
        <i class="bi small text-secondary" :class="open.has(r.code) ? 'bi-chevron-up' : 'bi-chevron-down'"></i>
      </button>
      <ul v-if="open.has(r.code)" class="list-unstyled small mb-2 ps-2" data-testid="weather-stations">
        <li v-for="s in r.stations" :key="s.name" class="d-flex gap-2 py-1">
          <span class="flex-grow-1">
            {{ s.name }}<span v-if="s.limit && s.limit !== r.limit" class="d-block text-muted">{{ s.limit }}</span>
          </span>
          <span class="text-nowrap" :class="color(s.tone, s.text)">{{ s.text }}</span>
        </li>
        <li v-if="!r.stations.length" class="text-muted py-1">No stations.</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.row-button {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  min-height: 44px;
  padding: 0.25rem 0;
  border: 0;
  background: none;
  color: inherit;
}
.line {
  border-top: 1px solid #2d3035;
}
</style>

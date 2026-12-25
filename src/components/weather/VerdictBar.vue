<script setup lang="ts">
import { computed } from 'vue'
import { hourTicks } from '@/utils/chart'
import type { Verdicts } from '@/features/weather/api'
import { nights, verdictSpans } from '@/features/weather/weather'

// Good and bad over the chosen time, with the night below it.
const props = defineProps<{ verdicts: Verdicts; from: number; to: number }>()

const at = (ms: number): number => ((Math.min(props.to, Math.max(props.from, ms)) - props.from) / (props.to - props.from)) * 100
const place = (from: number, to: number) => ({ left: `${at(from)}%`, width: `${at(to) - at(from)}%` })
const spans = computed(() => verdictSpans(props.verdicts, props.from, props.to))
const dark = computed(() => nights(props.verdicts.sun).filter((n) => n.to > props.from && n.from < props.to))
const ticks = computed(() => hourTicks(props.from, props.to, 5).filter((t) => at(t.v) > 4 && at(t.v) < 96))
</script>

<template>
  <section aria-label="Good and bad" data-testid="weather-bar">
    <h2 class="h6 mb-2">Good and bad</h2>
    <div class="track" style="height: 16px">
      <span v-for="s in spans" :key="s.from" :class="s.good ? 'good' : 'bad'" :style="place(s.from, s.to)" :title="s.good ? 'good' : 'bad'"></span>
    </div>
    <div class="track" style="height: 5px">
      <span v-for="n in dark" :key="n.from" class="night" :style="place(n.from, n.to)" title="night"></span>
    </div>
    <div class="ticks">
      <span v-for="t in ticks" :key="t.v" :style="{ left: `${at(t.v)}%` }">{{ t.label }}</span>
    </div>
    <div class="d-flex gap-3 small text-muted">
      <span><i class="key good"></i>good</span><span><i class="key bad"></i>bad</span><span><i class="key night"></i>night</span>
    </div>
  </section>
</template>

<style scoped>
.track {
  position: relative;
  overflow: hidden;
  margin-bottom: 2px;
  border-radius: 2px;
  background: #2d3035;
}
.track span {
  position: absolute;
  top: 0;
  bottom: 0;
}
.good {
  background: #198754;
}
.bad {
  background: #dc3545;
}
.night {
  background: #7b8cff;
}
.key {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 0.3rem;
  border-radius: 2px;
}
.ticks {
  position: relative;
  height: 1rem;
  color: #adb5bd;
  font-size: 10px;
}
.ticks span {
  position: absolute;
  transform: translateX(-50%);
}
</style>

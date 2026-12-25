<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { DEFAULT_MARGINS, layoutChart, readoutAt, type ChartSpec, type Margins } from '@/utils/chart'

// A line chart as SVG at the width it has. Tap or drag on it to read the values at that point. All the arithmetic is in
// `utils/chart.ts`; this only draws it.
const props = withDefaults(defineProps<{ spec: ChartSpec; title: string; height?: number; testid: string; margins?: Margins }>(), { height: 220, margins: () => DEFAULT_MARGINS })
const emit = defineEmits<{ width: [width: number] }>()

const box = ref<HTMLElement | null>(null)
const svg = ref<SVGSVGElement | null>(null)
const width = ref(320)
const layout = computed(() => layoutChart(props.spec, width.value, props.height, props.margins))

let observer: ResizeObserver | null = null
function measure(): void {
  const w = box.value?.clientWidth ?? 0
  if (w > 0 && w !== width.value) {
    width.value = w
    emit('width', w)
  }
}
onMounted(() => {
  measure()
  if (typeof ResizeObserver !== 'undefined' && box.value) {
    observer = new ResizeObserver(measure)
    observer.observe(box.value)
  }
})
onBeforeUnmount(() => observer?.disconnect())

const at = ref<number | null>(null)
const readout = computed(() => (at.value === null ? null : readoutAt(props.spec, at.value)))
function point(event: PointerEvent): void {
  const rect = svg.value?.getBoundingClientRect()
  if (!rect) return
  const { left, width: w } = layout.value.plot
  const px = Math.min(left + w, Math.max(left, event.clientX - rect.left))
  at.value = layout.value.xAt(px)
}
// A finger "leaves" as soon as it is lifted: the values stay then, until the next tap or until the page scrolls (cancel).
function leave(event: PointerEvent): void {
  if (event.pointerType === 'mouse') at.value = null
}
const legend = computed(() => props.spec.series.filter((s) => s.drawn !== false))
</script>

<template>
  <div :data-testid="testid">
    <div ref="box" style="width: 100%">
      <svg
        ref="svg"
        :width="layout.width"
        :height="layout.height"
        role="img"
        :aria-label="title"
        style="display: block; touch-action: pan-y; user-select: none"
        @pointerdown="point"
        @pointermove="point"
        @pointerleave="leave"
        @pointercancel="at = null"
      >
        <defs>
          <clipPath :id="`${testid}-clip`"><rect :x="layout.plot.left" :y="layout.plot.top" :width="layout.plot.width" :height="layout.plot.height" /></clipPath>
        </defs>
        <rect v-for="(b, i) in layout.bands" :key="`b${i}`" :x="b.x" :y="layout.plot.top" :width="b.width" :height="layout.plot.height" :fill="b.fill" />
        <rect v-for="(b, i) in layout.yBands" :key="`h${i}`" :x="layout.plot.left" :y="b.y" :width="layout.plot.width" :height="b.height" :fill="b.fill" data-testid="chart-limit" />
        <g stroke="rgba(255,255,255,0.1)" stroke-width="1">
          <line v-for="t in layout.yTicks" :key="`g${t.py}`" :x1="layout.plot.left" :x2="layout.plot.left + layout.plot.width" :y1="t.py" :y2="t.py" />
        </g>
        <g fill="#adb5bd" font-size="10">
          <text v-for="t in layout.yTicks" :key="`y${t.py}`" :x="layout.plot.left - 4" :y="t.py + 3" text-anchor="end">{{ t.label }}</text>
          <text v-for="t in layout.rightTicks" :key="`r${t.py}`" :x="layout.plot.left + layout.plot.width + 4" :y="t.py + 3">{{ t.label }}</text>
          <text v-for="t in layout.xTicks" :key="`x${t.px}`" :x="t.px" :y="layout.plot.top + layout.plot.height + 14" text-anchor="middle">{{ t.label }}</text>
        </g>
        <line v-for="(m, i) in layout.marks" :key="`m${i}`" :x1="m.x" :x2="m.x" :y1="layout.plot.top" :y2="layout.plot.top + layout.plot.height" :stroke="m.color" stroke-dasharray="2 3" />
        <path v-for="l in layout.lines" :key="l.name" :d="l.d" :clip-path="`url(#${testid}-clip)`" fill="none" :stroke="l.color" :stroke-width="l.width" :stroke-dasharray="l.dash" :stroke-linecap="l.dots ? 'round' : undefined" stroke-linejoin="round" />
        <line
          v-if="readout"
          :x1="layout.px(readout.x)"
          :x2="layout.px(readout.x)"
          :y1="layout.plot.top"
          :y2="layout.plot.top + layout.plot.height"
          stroke="#fff"
          stroke-width="1"
          data-testid="chart-cursor"
        />
      </svg>
    </div>
    <div class="d-flex flex-wrap gap-3 row-gap-0 small text-muted mt-1">
      <span v-for="s in legend" :key="s.name"><span class="d-inline-block align-middle me-1" :style="{ width: '14px', height: '3px', background: s.color }"></span>{{ s.name }}</span>
    </div>
    <div class="small mt-1" style="min-height: 1.5em" role="status" :data-testid="`${testid}-readout`">
      <template v-if="readout">
        <strong>{{ readout.text }}</strong>
        <span v-for="v in readout.values" :key="v.name" class="ms-2"><span :style="{ color: v.color }">{{ v.name }}</span> {{ v.text }}</span>
      </template>
      <span v-else class="text-muted">Tap the chart to read values.</span>
    </div>
  </div>
</template>

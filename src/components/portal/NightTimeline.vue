<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { skyBands, type Night, type Site } from '@/features/portal/night'
import { stateLabel, type Observation } from '@/features/portal/observations'
import type { Reservation } from '@/features/portal/reservations'
import { clock, isRunning, isShown, layoutTimeline, lengthText, type Block, type Timeline } from '@/features/portal/timeline'

// The observations of a night, time running down. Scrolls by itself: to the present when it appears, and never because
// of a refresh. Every night needs its own instance (`key`). The arithmetic is in `features/portal/timeline.ts`.
const props = defineProps<{
  night: Night
  site: Site
  observations: Observation[]
  now: number
  nameOf: (o: Observation) => string
  colorOf: (o: Observation) => string
  selected: number | null
  // Whether every observation is in the list: only then nothing planned means free.
  complete: boolean
  reservations?: Reservation[]
}>()
const emit = defineEmits<{ select: [id: number]; reservation: [id: number] }>()

const bands = computed(() => skyBands(props.site, props.night))
const line = computed<Timeline>(() => layoutTimeline(props.observations.filter((o) => isShown(o, props.now)), props.night, bands.value, props.now, props.reservations))
const nowY = computed(() => (props.now >= props.night.start && props.now < props.night.end ? line.value.yOf(props.now) : null))

const box = ref<HTMLElement | null>(null)
const TOP = 12
const scrollTop = ref(0)
const viewHeight = ref(0)
function measure(): void {
  scrollTop.value = box.value?.scrollTop ?? 0
  viewHeight.value = box.value?.clientHeight ?? 0
}

function toNow(): void {
  if (box.value && nowY.value !== null) box.value.scrollTop = nowY.value + TOP - box.value.clientHeight / 3
  measure()
}
// The present, or else where the first observation or reservation begins.
function toStart(): void {
  if (nowY.value !== null) return toNow()
  const firsts = [line.value.blocks[0]?.top, line.value.reserved[0]?.warmUp?.top ?? line.value.reserved[0]?.top].filter((y) => y !== undefined)
  if (box.value && firsts.length) box.value.scrollTop = Math.max(0, Math.min(...firsts) - 24)
  measure()
}

// The part being read stays where it is when the scale changes above it.
watch(line, async (_next, before) => {
  const el = box.value
  if (!el) return
  const y = el.scrollTop - TOP
  const t = before.timeAt(y)
  const rest = y - before.yOf(t)
  await nextTick()
  el.scrollTop = line.value.yOf(t) + rest + TOP
  measure()
})
// The selected observation is in view, also when its panel or the other orientation of a tablet takes some of the height.
const selectedBlock = () => line.value.blocks.find((b) => b.obs.id === props.selected)
function showSelected(): void {
  const block = selectedBlock()
  const el = box.value
  if (block && el) {
    const top = block.top + TOP
    if (top < el.scrollTop) el.scrollTop = top - 8
    else if (top + Math.min(block.height, el.clientHeight) > el.scrollTop + el.clientHeight) el.scrollTop = Math.min(top - 8, top + block.height - el.clientHeight + 8)
  }
  measure()
}
watch(() => props.selected, () => void nextTick(showSelected))
// Not if somebody has scrolled away from it.
function onResize(): void {
  const block = selectedBlock()
  const seen = block && block.top + TOP < scrollTop.value + viewHeight.value && block.top + block.height + TOP > scrollTop.value
  if (seen) showSelected()
  else measure()
}

let observer: ResizeObserver | null = null
onMounted(() => {
  toStart()
  if (typeof ResizeObserver !== 'undefined' && box.value) {
    observer = new ResizeObserver(onResize)
    observer.observe(box.value)
  }
})
onBeforeUnmount(() => observer?.disconnect())

const nowOutside = computed(() => {
  if (nowY.value === null || viewHeight.value === 0) return false
  const y = nowY.value + TOP - scrollTop.value
  return y < 0 || y > viewHeight.value
})

const px = (n: number): string => `${n}px`
const stateText = (o: Observation): string => (isRunning(o, props.now) ? 'running' : stateLabel(o.state))
const label = (b: Block): string => `${props.nameOf(b.obs)}, ${clock(b.obs.start)} to ${clock(b.obs.end)}, ${stateText(b.obs)}`
const column = (b: Block) => ({ left: `${(100 * b.lane) / b.lanes}%`, width: `calc(${100 / b.lanes}% - 2px)` })
</script>

<template>
  <div class="position-relative flex-grow-1" style="min-height: 0">
    <div ref="box" class="h-100 overflow-auto night-box" data-testid="schedule-timeline" @scroll.passive="measure">
      <div class="position-relative" :style="{ height: px(line.height), margin: `${TOP}px 0` }">
        <div v-for="(b, i) in line.bands" :key="`s${i}`" class="sky" :class="`sky-${b.level}`" :style="{ top: px(b.top), height: px(b.height) }"></div>
        <div v-for="h in line.hours" :key="h.t" class="hour" :style="{ top: px(h.y) }">
          <span v-if="nowY === null || Math.abs(h.y + 9 - nowY) > 18">{{ clock(h.t).slice(0, 2) }}</span>
        </div>
        <div class="content">
          <div v-for="f in line.folds" :key="`f${f.from}`" class="fold small text-muted" :style="{ top: px(f.top), height: px(f.height) }" data-testid="schedule-fold">
            <span class="text-truncate">{{ lengthText(f.to - f.from) }}{{ f.reserved !== undefined ? ` reserved: ${f.reserved}` : complete ? ' free' : '' }}</span>
          </div>
          <template v-for="r in line.reserved" :key="`r${r.reservation.id}`">
            <div v-if="r.warmUp" class="warm-up" :style="{ top: px(r.warmUp.top), height: px(r.warmUp.height) }" data-testid="schedule-warm-up">
              <span class="reserved-label">Warm-up</span>
            </div>
            <button
              v-if="r.height > 0"
              type="button"
              class="reserved"
              :style="{ top: px(r.top), height: px(r.height) }"
              :aria-label="`Reserved: ${r.reservation.reason}, ${clock(r.reservation.start)} to ${clock(r.reservation.end)}`"
              :data-testid="`schedule-reserved-${r.reservation.id}`"
              @click="emit('reservation', r.reservation.id)"
            >
              <span v-if="r.label" class="reserved-label">Reserved: {{ r.reservation.reason }}</span>
            </button>
          </template>
          <button
            v-for="b in line.blocks"
            :key="b.obs.id"
            type="button"
            class="tap"
            :style="{ top: px(b.tapTop), height: px(b.tapHeight), ...column(b) }"
            :aria-label="label(b)"
            :aria-pressed="selected === b.obs.id"
            :data-testid="`schedule-obs-${b.obs.id}`"
            @click="emit('select', b.obs.id)"
          >
            <span
              class="block"
              :class="[`state-${b.obs.state}`, { running: isRunning(b.obs, now), selected: selected === b.obs.id }]"
              :style="{ top: px(b.top - b.tapTop), height: px(b.height - 2), borderLeftColor: colorOf(b.obs) }"
            >
              <span class="d-flex gap-2">
                <span class="text-truncate flex-grow-1">{{ nameOf(b.obs) }}</span>
                <i v-if="b.obs.state === 'completed'" class="bi bi-check-lg"></i>
                <span v-else-if="b.obs.state !== 'pending'" class="text-nowrap">{{ stateText(b.obs) }}</span>
              </span>
              <span v-if="b.twoLines" class="times text-truncate">{{ clock(b.obs.start) }} to {{ clock(b.obs.end) }}</span>
            </span>
          </button>
        </div>
        <div v-if="nowY !== null" class="now" :style="{ top: px(nowY) }" data-testid="schedule-now"><span>{{ clock(now) }}</span></div>
      </div>
    </div>
    <button v-if="nowOutside" type="button" class="btn btn-primary btn-sm now-button" data-testid="schedule-to-now" @click="toNow">Now</button>
  </div>
</template>

<style scoped>
.night-box {
  overscroll-behavior: contain;
  /* the browser's own correction would come on top of ours */
  overflow-anchor: none;
}
.sky {
  position: absolute;
  left: 0;
  right: 0;
}
.sky-day { background: #2b3a52; }
.sky-civil { background: #212d47; }
.sky-nautical { background: #18213a; }
.sky-astro { background: #10172b; }
.sky-night { background: #090d1a; }
.hour {
  position: absolute;
  left: 0;
  right: 0;
  border-top: 1px solid rgba(255, 255, 255, 0.12);
}
.hour span {
  display: block;
  width: 34px;
  text-align: center;
  font-size: 0.75rem;
  line-height: 1.1rem;
  color: #c3cad4;
}
.content {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 36px;
  right: 6px;
}
.fold {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-block: 1px dashed rgba(255, 255, 255, 0.25);
}
/* Hatched, so that it is never color alone. */
.reserved,
.warm-up {
  position: absolute;
  left: 0;
  right: 0;
  overflow: hidden;
  padding: 0;
  border: 1px solid #b58900;
  text-align: left;
}
.reserved {
  background: repeating-linear-gradient(45deg, rgba(255, 193, 7, 0.32) 0 6px, rgba(255, 193, 7, 0.1) 6px 14px);
}
.warm-up {
  border-bottom: 0;
  border-style: dashed;
  background: repeating-linear-gradient(45deg, rgba(255, 193, 7, 0.14) 0 3px, transparent 3px 14px);
}
.reserved-label {
  position: absolute;
  top: 1px;
  left: 1px;
  max-width: calc(100% - 2px);
  overflow: hidden;
  padding: 0 7px;
  border-radius: 2px;
  background: #3a2f0b;
  color: #ffe08a;
  font-size: 0.8rem;
  line-height: 1.25rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.reserved:focus-visible {
  outline: 2px solid #6ea8fe;
}
.tap {
  position: absolute;
  padding: 0;
  border: 0;
  background: none;
  text-align: left;
}
.block {
  position: absolute;
  left: 0;
  right: 0;
  overflow: hidden;
  padding: 1px 8px;
  border: 1px solid #4b5563;
  border-left: 5px solid;
  border-radius: 3px;
  background: #2a313c;
  color: #f1f3f5;
  font-size: 0.8rem;
  line-height: 1.25rem;
}
.block .times {
  display: block;
  color: #b6bec9;
  font-size: 0.75rem;
  line-height: 1rem;
}
.state-completed {
  background: #1d2229;
  color: #a9b1bc;
}
.state-failed,
.state-aborted {
  background: #842029;
  border-color: #dc3545;
}
.state-failed .times,
.state-aborted .times {
  color: #f1c6ca;
}
.running {
  border-color: #6ea8fe;
  border-style: dashed;
  border-left-style: solid;
}
.selected {
  outline: 2px solid #fff;
  outline-offset: -1px;
}
.tap:focus-visible .block {
  outline: 2px solid #6ea8fe;
}
.now {
  position: absolute;
  left: 0;
  right: 0;
  /* thin and see-through: it crosses the text of what is running */
  border-top: 1px solid rgba(255, 100, 100, 0.7);
  pointer-events: none;
}
.now span {
  position: absolute;
  top: -0.6rem;
  left: 0;
  padding: 0 2px;
  border-radius: 3px;
  background: #b02a37;
  color: #fff;
  font-size: 0.7rem;
  line-height: 1.1rem;
}
.now-button {
  position: absolute;
  right: 16px;
  bottom: 16px;
  min-width: 64px;
  min-height: 44px;
}
</style>

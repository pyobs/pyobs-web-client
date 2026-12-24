<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { formatAge } from '@/features/admin/format'
import { createWebcam } from '@/features/webcams/useWebcam'
import { intervalOf, intervalText, type Webcam } from '@/features/webcams/webcams'
import { TAP_SCALE, WHOLE, clampView, fitted, zoomAt, type Point, type View } from '@/features/webcams/zoom'

// One webcam with its image, in the list or over the whole screen (`full`), where it can be zoomed. It is the same
// element in both cases, so a new image doesn't change the zoom.
const props = defineProps<{ webcam: Webcam; choice: number; paused: boolean; full: boolean; now: number }>()
const emit = defineEmits<{ open: []; close: [] }>()

const camera = createWebcam(props.webcam.url)
const { image, loadedAt, loading, failed } = camera
defineExpose({ refresh: camera.refresh, loading })

const interval = computed(() => intervalOf(props.choice, props.webcam))
watch(interval, (seconds) => camera.setInterval(seconds), { immediate: true })
watch(() => props.paused, (value) => camera.setPaused(value))

const host = ref<HTMLElement | null>(null)
const box = ref<HTMLElement | null>(null)
watch(image, (next) => {
  if (!next || !host.value) return
  next.alt = props.webcam.name
  next.draggable = false
  host.value.replaceChildren(next)
})
onMounted(camera.start)
onBeforeUnmount(camera.stop)

const age = computed(() => (loadedAt.value === null ? '' : formatAge((props.now - loadedAt.value) / 1000)))
// Only where the camera's own limit is what counts.
const slower = computed(() => (interval.value !== null && interval.value > props.choice ? intervalText(interval.value) : ''))

// Zoom, only over the whole screen: two fingers, double tap, mouse wheel, drag.
const view = ref<View>(WHOLE)
const style = computed(() => (props.full ? { transform: `translate(${view.value.x}px, ${view.value.y}px) scale(${view.value.scale})` } : {}))
function set(next: View): void {
  const el = box.value
  if (!el) return
  const room = { width: el.clientWidth, height: el.clientHeight }
  const size = image.value ? fitted({ width: image.value.naturalWidth, height: image.value.naturalHeight }, room) : room
  view.value = clampView(next, size, room)
}
const reset = (): void => {
  view.value = WHOLE
}
watch(
  () => props.full,
  async (full) => {
    reset()
    fingers.clear()
    await nextTick()
    if (full) box.value?.focus()
  },
)

function fromCentre(event: { clientX: number; clientY: number }): Point {
  const rect = box.value!.getBoundingClientRect()
  return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 }
}
const fingers = new Map<number, Point>()
let tapAt = 0
let tapped: Point = { x: 0, y: 0 }
let travelled = 0

function down(event: PointerEvent): void {
  if (!props.full) return
  box.value?.setPointerCapture(event.pointerId)
  fingers.set(event.pointerId, fromCentre(event))
  // A second finger makes it no tap.
  travelled = fingers.size === 1 ? 0 : Infinity
}
function move(event: PointerEvent): void {
  const before = fingers.get(event.pointerId)
  if (!props.full || !before) return
  const after = fromCentre(event)
  travelled += Math.hypot(after.x - before.x, after.y - before.y)
  const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1]
  fingers.set(event.pointerId, after)
  if (!other) return set({ ...view.value, x: view.value.x + after.x - before.x, y: view.value.y + after.y - before.y })
  const middle = (p: Point): Point => ({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 })
  const gap = (p: Point): number => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y))
  set(zoomAt(view.value, gap(after) / gap(before), middle(before), middle(after)))
}
function up(event: PointerEvent): void {
  if (!props.full || !fingers.delete(event.pointerId) || fingers.size > 0) return
  if (event.type === 'pointercancel' || travelled > 10) return
  const at = fromCentre(event)
  if (event.timeStamp - tapAt < 350 && Math.hypot(at.x - tapped.x, at.y - tapped.y) < 40) {
    set(view.value.scale > 1 ? WHOLE : zoomAt(WHOLE, TAP_SCALE, at))
    tapAt = 0
  } else {
    tapAt = event.timeStamp
    tapped = at
  }
}
function wheel(event: WheelEvent): void {
  if (!props.full) return
  event.preventDefault()
  set(zoomAt(view.value, Math.exp(-event.deltaY / 400), fromCentre(event)))
}
function open(): void {
  if (!props.full && image.value) emit('open')
}

onMounted(() => window.addEventListener('resize', reset))
onBeforeUnmount(() => window.removeEventListener('resize', reset))
</script>

<template>
  <section class="cam" :class="{ full }" :aria-label="webcam.name" data-testid="webcam">
    <div class="caption d-flex align-items-center gap-2">
      <h2 class="h6 mb-0 text-truncate">{{ webcam.name }}</h2>
      <span v-if="slower" class="text-muted small text-nowrap">{{ slower }}</span>
      <span class="flex-grow-1"></span>
      <span v-if="loading" class="spinner-border spinner-border-sm text-secondary" role="status" aria-label="Loading"></span>
      <span v-if="failed" class="text-warning small text-nowrap" data-testid="webcam-failed">No answer</span>
      <span v-if="age" class="text-muted small text-nowrap" data-testid="webcam-age">{{ age }}</span>
      <button v-if="full" type="button" class="btn btn-outline-secondary close" aria-label="Close" @click="emit('close')"><i class="bi bi-x-lg"></i></button>
    </div>
    <div
      ref="box"
      class="box"
      :class="{ empty: !image }"
      :role="full ? undefined : 'button'"
      :tabindex="full ? -1 : 0"
      :aria-label="full ? undefined : `Show ${webcam.name} large`"
      data-testid="webcam-box"
      @click="open"
      @keydown.enter="open"
      @keydown.esc="full && emit('close')"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="up"
      @pointercancel="up"
      @wheel="wheel"
    >
      <div ref="host" class="host" :style="style" data-testid="webcam-host"></div>
    </div>
  </section>
</template>

<style scoped>
.caption {
  min-height: 32px;
}
.box {
  overflow: hidden;
  border-radius: 6px;
  background: #000;
  cursor: zoom-in;
}
.box.empty {
  aspect-ratio: 4 / 3;
  cursor: default;
}
.host :deep(img) {
  display: block;
  width: 100%;
  max-height: calc(100vh - 150px);
  object-fit: contain;
}
.full {
  position: fixed;
  inset: 0;
  z-index: 1050;
  display: flex;
  flex-direction: column;
  padding-top: env(safe-area-inset-top);
  padding-bottom: env(safe-area-inset-bottom);
  background: #000;
}
.full .caption {
  z-index: 1;
  padding: 4px 8px;
  background: #111316;
}
.full .box {
  flex: 1;
  min-height: 0;
  border-radius: 0;
  outline: none;
  cursor: grab;
  touch-action: none;
}
.full .host,
.full .host :deep(img) {
  width: 100%;
  height: 100%;
  max-height: none;
}
.full .host {
  transform-origin: center;
}
.close {
  flex: none;
  width: 44px;
  height: 44px;
  padding: 0;
}
</style>

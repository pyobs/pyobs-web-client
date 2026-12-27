<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { formatAge } from '@/features/admin/format'
import { createWebcam } from '@/features/webcams/useWebcam'
import { intervalOf, intervalText, type Webcam } from '@/features/webcams/webcams'
import { useZoom } from '@/features/webcams/useZoom'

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

// Only over the whole screen.
const { style, down, move, up, wheel } = useZoom(
  box,
  () => props.full,
  () => image.value && { width: image.value.naturalWidth, height: image.value.naturalHeight },
)
function open(): void {
  if (!props.full && image.value) emit('open')
}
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

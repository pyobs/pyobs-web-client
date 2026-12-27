<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { App } from '@capacitor/app'
import { createLatestImage, imageAge, imageProblem, type ImageSource } from '@/features/hub/latestImage'
import { useZoom } from '@/features/webcams/useZoom'

// The latest image of a site with what it shows and how old it is. A tap shows it over the whole screen, where it can be zoomed.
// Nothing at all for a site without a source of images.
const props = defineProps<{ source: () => Promise<ImageSource | null>; now: number }>()

const latest = createLatestImage(() => props.source())
const { image, error, refresh } = latest
defineExpose({ refresh })
const problem = computed(() => imageProblem(error.value))
const alt = computed(() => `Latest image: ${image.value?.title ?? ''}`)

// A step in the history, so that Android's back closes it.
const route = useRoute()
const router = useRouter()
const full = computed(() => image.value !== null && route.query.image !== undefined)
function open(): void {
  if (!full.value) void router.push({ query: { image: '1' } })
}
function close(): void {
  if (window.history.state?.back != null) router.back()
  else void router.replace({ query: {} })
}

const box = ref<HTMLElement | null>(null)
const picture = ref<HTMLImageElement | null>(null)
const { style, down, move, up, wheel } = useZoom(
  box,
  () => full.value,
  () => picture.value && { width: picture.value.naturalWidth, height: picture.value.naturalHeight },
)

let listener: { remove: () => Promise<void> } | undefined
let gone = false
onMounted(() => {
  latest.start()
  void App.addListener('appStateChange', ({ isActive }) => latest.setPaused(!isActive)).then((handle) => {
    if (gone) void handle.remove()
    else listener = handle
  })
})
onBeforeUnmount(() => {
  gone = true
  latest.stop()
  void listener?.remove()
})
</script>

<template>
  <section v-if="image || problem" aria-label="Latest image" data-testid="latest-image">
    <div v-if="image" :class="{ full }">
      <div
        ref="box"
        class="box"
        :role="full ? undefined : 'button'"
        :tabindex="full ? -1 : 0"
        :aria-label="full ? undefined : 'Show the latest image large'"
        data-testid="latest-image-box"
        @click="open"
        @keydown.enter="open"
        @keydown.esc="full && close()"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="up"
        @wheel="wheel"
      >
        <img ref="picture" :src="image.url" :alt="alt" :style="style" draggable="false" />
      </div>
      <div class="caption d-flex align-items-center gap-2 small">
        <span class="text-truncate" data-testid="latest-image-title">{{ image.title }}</span>
        <span class="text-muted text-nowrap">{{ image.details }}</span>
        <span class="flex-grow-1"></span>
        <span class="text-muted text-nowrap" data-testid="latest-image-age">{{ imageAge(image.time, now) }}</span>
        <button v-if="full" type="button" class="btn btn-outline-secondary close" aria-label="Close" @click="close"><i class="bi bi-x-lg"></i></button>
      </div>
    </div>
    <p v-if="problem" class="text-muted small mb-0" data-testid="latest-image-problem">{{ problem }}</p>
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
.box img {
  display: block;
  width: 100%;
  max-height: 70vh;
  object-fit: contain;
}
.full {
  position: fixed;
  inset: 0;
  z-index: 1050;
  display: flex;
  flex-direction: column-reverse;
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
.full .box img {
  height: 100%;
  max-height: none;
  transform-origin: center;
}
.close {
  flex: none;
  width: 44px;
  height: 44px;
  padding: 0;
}
</style>

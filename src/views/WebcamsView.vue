<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { App } from '@capacitor/app'
import WebcamImage from '@/components/webcams/WebcamImage.vue'
import { useSites } from '@/composables/useSites'
import { CHOICES, loadChoice, saveChoice, webcamsOf } from '@/features/webcams/webcams'
import { leave } from '@/utils/navigateBack'
import { siteHome } from '@/features/hub/siteNav'

// The webcams of a site, from its site file. The images are public: no login, and no token goes to them.
const route = useRoute()
const router = useRouter()
const domain = String(route.params.domain)
const { getSite, refreshStale } = useSites()
const site = computed(() => getSite(domain).site)
const siteName = computed(() => site.value?.name ?? domain)
const webcams = computed(() => webcamsOf(site.value))

const choice = ref(loadChoice(domain))
watch(choice, (seconds) => saveChoice(domain, seconds))

const looked = ref(false)
const paused = ref(false)
const now = ref(Date.now())
let clock: ReturnType<typeof setInterval> | undefined
let listener: { remove: () => Promise<void> } | undefined
let gone = false
onMounted(() => {
  void refreshStale(domain).then(() => (looked.value = true))
  clock = setInterval(() => (now.value = Date.now()), 1000)
  void App.addListener('appStateChange', ({ isActive }) => {
    now.value = Date.now()
    paused.value = !isActive
  }).then((handle) => {
    if (gone) void handle.remove()
    else listener = handle
  })
})
onUnmounted(() => {
  gone = true
  clearInterval(clock)
  void listener?.remove()
})

type Shown = InstanceType<typeof WebcamImage>
const shown = ref<Shown[]>([])
const allLoading = computed(() => shown.value.length > 0 && shown.value.every((w) => w.loading))
const refresh = (): void => shown.value.forEach((w) => void w.refresh())

// The large image is a step in the history, so that Android's back closes it.
const large = computed(() => (typeof route.query.cam === 'string' ? Number(route.query.cam) : null))
const open = (index: number): void => void router.push({ query: { cam: String(index) } })
const hasBack = (): boolean => window.history.state?.back != null
function close(): void {
  if (hasBack()) router.back()
  else void router.replace({ query: {} })
}
const goBack = (): void => leave(router, siteHome(domain))
</script>

<template>
  <div class="screen text-light">
    <div class="wide mx-auto">
      <div class="d-flex align-items-center gap-2 mb-2">
        <button type="button" class="btn btn-outline-secondary btn-sm target" @click="goBack">Back</button>
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">Webcams · {{ siteName }}</h1>
      </div>
      <template v-if="webcams.length">
        <div class="d-flex align-items-center gap-2 mb-2">
          <select v-model.number="choice" class="form-select form-select-sm target" style="width: auto" aria-label="Refresh interval" data-testid="webcam-interval">
            <option v-for="c in CHOICES" :key="c.seconds" :value="c.seconds">{{ c.label }}</option>
          </select>
          <span class="flex-grow-1"></span>
          <button type="button" class="btn btn-outline-primary btn-sm target" :disabled="allLoading" data-testid="webcam-refresh" @click="refresh">
            <i class="bi bi-arrow-clockwise me-1"></i>Refresh
          </button>
        </div>
        <div class="cams" :class="{ several: webcams.length > 1 }">
          <WebcamImage
            v-for="(w, i) in webcams"
            :key="w.url"
            ref="shown"
            :webcam="w"
            :choice="choice"
            :paused="paused"
            :full="large === i"
            :now="now"
            @open="open(i)"
            @close="close"
          />
        </div>
      </template>
      <p v-else-if="looked" class="text-muted small" data-testid="webcam-none">{{ siteName }} has no webcams.</p>
      <p v-else class="text-muted small"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…</p>
    </div>
  </div>
</template>

<style scoped>
.screen {
  height: 100vh;
  overflow: auto;
  padding: calc(0.5rem + env(safe-area-inset-top)) 0.5rem calc(0.5rem + env(safe-area-inset-bottom) + var(--site-nav, 0px));
  background-color: #111316;
}
.wide {
  max-width: 1600px;
}
.target {
  min-height: 44px;
}
.cams {
  display: grid;
  gap: 1rem;
  grid-template-columns: minmax(0, 1fr);
}
@media (min-width: 992px) {
  .cams.several {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>

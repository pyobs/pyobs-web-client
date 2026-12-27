<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { SiteNavEntry, SiteTab } from '@/features/hub/siteNav'

// The bar at the bottom of a site's pages. Going from one service to another replaces the page, so that "Back" always
// leads to the overview. With more services than fit, the bar scrolls sideways.
const props = defineProps<{ entries: SiteNavEntry[]; active: SiteTab }>()
const router = useRouter()

function open(entry: SiteNavEntry): void {
  if (router.currentRoute.value.path === entry.path) return
  if (props.active === 'overview') void router.push(entry.path)
  else if (entry.tab === 'overview' && window.history.state?.back === entry.path) router.back()
  else void router.replace(entry.path)
}

// The active entry in the middle, as far as the bar can scroll.
const bar = ref<HTMLElement | null>(null)
function showActive(): void {
  const entry = bar.value?.querySelector<HTMLElement>('.active')
  if (bar.value && entry) bar.value.scrollLeft = entry.offsetLeft - (bar.value.clientWidth - entry.offsetWidth) / 2
}
onMounted(showActive)
watch([() => props.active, () => props.entries.length], showActive, { flush: 'post' })

// A mouse wheel only turns up and down.
function onWheel(event: WheelEvent): void {
  if (bar.value && !event.deltaX) bar.value.scrollLeft += event.deltaY
}
</script>

<template>
  <nav class="site-nav" aria-label="Services" data-testid="site-nav">
    <div ref="bar" class="entries" data-testid="site-nav-entries" @wheel.passive="onWheel">
      <button
        v-for="e in entries"
        :key="e.tab"
        type="button"
        class="entry"
        :class="{ active: e.tab === active }"
        :aria-current="e.tab === active ? 'page' : undefined"
        :data-testid="`site-nav-${e.tab}`"
        @click="open(e)"
      >
        <i class="bi" :class="e.icon" aria-hidden="true"></i>
        <span v-if="e.connected" class="connected" data-testid="site-nav-connected"><span class="visually-hidden">Connected</span></span>
        <span>{{ e.label }}</span>
      </button>
    </div>
  </nav>
</template>

<style scoped>
.site-nav {
  position: fixed;
  z-index: 1020;
  right: 0;
  bottom: 0;
  left: 0;
  padding-bottom: env(safe-area-inset-bottom);
  background-color: #1a1d21;
  border-top: 1px solid #2d3035;
}
.entries {
  position: relative;
  display: flex;
  max-width: 560px;
  height: 56px;
  margin: 0 auto;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  /* An entry that is cut off shows that there is more. */
  scrollbar-width: none;
}
.entries::-webkit-scrollbar {
  display: none;
}
.entry {
  position: relative;
  display: flex;
  flex: 1 0 56px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: 56px;
  padding: 0;
  border: 0;
  background: none;
  color: #adb5bd;
  font-size: 0.7rem;
}
.connected {
  position: absolute;
  top: 8px;
  left: calc(50% + 9px);
  width: 9px;
  height: 9px;
  background-color: #198754;
  border: 1px solid #1a1d21;
  border-radius: 50%;
}
.entry i {
  font-size: 1.25rem;
  line-height: 1.3;
}
.entry.active {
  color: #6ea8fe;
}
.entry:focus-visible {
  outline: 2px solid #6ea8fe;
  outline-offset: -2px;
}
</style>

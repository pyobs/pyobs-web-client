<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { SiteNavEntry, SiteTab } from '@/features/hub/siteNav'
import { leavePage } from '@/composables/useUnsavedChanges'
import { goBackBy, stepsBackTo } from '@/utils/historyPaths'

// The navigation between a site's services, at the bottom or (`rail`) at the left. Going from one service to another replaces the page,
// so that "Back" always leads to the overview. With more services than fit, it scrolls.
const props = defineProps<{ entries: SiteNavEntry[]; active: SiteTab; rail?: boolean }>()
const router = useRouter()

const tabAt = (path: string): SiteTab | undefined => props.entries.find((e) => e.path === path)?.tab

function open(entry: SiteNavEntry): void {
  const here = router.currentRoute.value.path
  if (here === entry.path) return
  if (tabAt(here)) void move(entry)
  // From a page behind a service (only the rail is there): first back to the service, or the page and its list would stay in the history.
  else
    void leavePage(async () => {
      // Opened next to its list, there is only the overview below.
      if (entry.tab !== 'overview' && stepsBackTo((path) => tabAt(path) === 'overview') === 1) return router.replace(entry.path)
      const steps = stepsBackTo((path) => tabAt(path) !== undefined)
      if (steps !== null) await goBackBy(router, steps)
      if (router.currentRoute.value.path !== entry.path) await move(entry)
    })
}

async function move(entry: SiteNavEntry): Promise<void> {
  if (tabAt(router.currentRoute.value.path) === 'overview') await router.push(entry.path)
  else if (entry.tab === 'overview' && window.history.state?.back === entry.path) router.back()
  else await router.replace(entry.path)
}

// The active entry in the middle, as far as the bar can scroll.
const bar = ref<HTMLElement | null>(null)
function showActive(): void {
  const entry = bar.value?.querySelector<HTMLElement>('.active')
  if (!bar.value || !entry) return
  bar.value.scrollLeft = entry.offsetLeft - (bar.value.clientWidth - entry.offsetWidth) / 2
  bar.value.scrollTop = entry.offsetTop - (bar.value.clientHeight - entry.offsetHeight) / 2
}
onMounted(showActive)
watch([() => props.active, () => props.entries.length, () => props.rail], showActive, { flush: 'post' })

// A mouse wheel only turns up and down.
function onWheel(event: WheelEvent): void {
  if (bar.value && !props.rail && !event.deltaX) bar.value.scrollLeft += event.deltaY
}
</script>

<template>
  <nav class="site-nav" :class="{ rail }" aria-label="Services" data-testid="site-nav">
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
  /* All entries a site can have */
  max-width: 672px;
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
.rail {
  top: 0;
  right: auto;
  width: var(--site-rail);
  padding-top: calc(0.5rem + env(safe-area-inset-top));
  padding-left: env(safe-area-inset-left);
  border-top: 0;
  border-right: 1px solid #2d3035;
}
.rail .entries {
  flex-direction: column;
  height: 100%;
  overflow: hidden auto;
  overscroll-behavior: contain;
}
.rail .entry {
  flex: 0 0 60px;
  width: 100%;
}
.rail .entry.active {
  background-color: #0d6efd20;
}
.entry:focus-visible {
  outline: 2px solid #6ea8fe;
  outline-offset: -2px;
}
</style>

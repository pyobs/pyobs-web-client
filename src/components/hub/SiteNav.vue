<script setup lang="ts">
import { useRouter } from 'vue-router'
import type { SiteNavEntry, SiteTab } from '@/features/hub/siteNav'

// The bar at the bottom of a site's pages. Going from one service to another replaces the page, so that "Back" always
// leads to the overview.
const props = defineProps<{ entries: SiteNavEntry[]; active: SiteTab }>()
const router = useRouter()

function open(entry: SiteNavEntry): void {
  if (router.currentRoute.value.path === entry.path) return
  if (props.active === 'overview') void router.push(entry.path)
  else if (entry.tab === 'overview' && window.history.state?.back === entry.path) router.back()
  else void router.replace(entry.path)
}
</script>

<template>
  <nav class="site-nav" aria-label="Services" data-testid="site-nav">
    <div class="entries">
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
  display: flex;
  max-width: 560px;
  height: 56px;
  margin: 0 auto;
}
.entry {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
  color: #adb5bd;
  font-size: 0.7rem;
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

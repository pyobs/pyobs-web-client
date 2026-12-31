<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useBreakpoint } from '@/composables/useBreakpoint'

// The list of a service and what was chosen in it (the child route): next to each other where there is room, else one of the two. The list
// isn't mounted behind the detail then, or it would keep asking its server. The detail stays in the same place of the template in all
// layouts, so rotating a tablet loses nothing that was typed there. See specs/plans/2026-12-31-tablet-layout.md.
// `fresh`: every entry gets a page of its own, for pages that don't follow their address. An answer for the one before can't end up in it.
const props = defineProps<{ hint: string; fresh?: boolean }>()
const route = useRoute()
const { layout } = useBreakpoint()
const split = computed(() => layout.value === 'split')
const chosen = computed(() => route.matched.length > 1)
// The views read the site only once.
const domain = computed(() => String(route.params.domain).toLowerCase())
const detail = computed(() => (props.fresh ? `${domain.value} ${route.path}` : domain.value))
</script>

<template>
  <div :class="{ split }">
    <div v-if="split || !chosen" :key="`list ${domain}`" class="list" data-testid="split-list"><slot></slot></div>
    <div class="detail" data-testid="split-detail">
      <RouterView v-slot="{ Component }">
        <component :is="Component" v-if="Component" :key="detail" />
        <p v-else-if="split" class="hint text-muted" data-testid="split-hint">{{ hint }}</p>
      </RouterView>
    </div>
  </div>
</template>

<style scoped>
.split {
  display: flex;
  height: 100vh;
  background-color: #111316;
}
.split > .list {
  flex: none;
  width: 340px;
  border-right: 1px solid #2d3035;
}
/* The entry that is open. `data-entry`: the modules have a style of their own. */
.split > .list :deep([data-entry][aria-current]) {
  background-color: #0d6efd30;
  box-shadow: inset 3px 0 #6ea8fe;
  /* Scrolled to, it isn't below the bars of the system. */
  scroll-margin: calc(0.5rem + env(safe-area-inset-top)) 0 calc(0.5rem + env(safe-area-inset-bottom));
}
.split > .detail {
  flex: 1 1 0;
  min-width: 0;
}
.hint {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  margin: 0;
}
</style>

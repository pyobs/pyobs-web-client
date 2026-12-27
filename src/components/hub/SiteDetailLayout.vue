<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useXmpp } from '@/composables/useXmpp'
import { modulesPath } from '@/features/hub/siteNav'
import { widgetsForModule } from '@/moduleWidgets'
import { goUp } from '@/utils/navigateBack'

// The pages behind a site's Modules page: a module, the shell, events, settings. No bar, "Back" leads to the modules.
// The views are shared with the old XMPP part (AppLayout.vue), whose titles (`page-title`) are hidden here.
const props = defineProps<{ domain: string }>()
const route = useRoute()
const router = useRouter()
const { modules } = useXmpp()

const TITLES: Record<string, string> = { shell: 'Shell', events: 'Events', settings: 'Settings' }
const title = computed(() => TITLES[String(route.name)] ?? '')

// The title of a module page is a menu of the modules that have one.
const current = computed(() => (route.name === 'module' ? String(route.params.jid) : ''))
const choice = computed(() => {
  const list = modules.value
    .filter((m) => m.jid === current.value || widgetsForModule(m).length > 0)
    .map((m) => ({ jid: m.jid, name: m.name }))
    .sort((a, b) => a.name.localeCompare(b.name))
  // It may be offline.
  return list.some((m) => m.jid === current.value) ? list : [{ jid: current.value, name: current.value.split('@')[0]! }, ...list]
})
function choose(event: Event): void {
  void router.replace({ name: 'module', params: { jid: (event.target as HTMLSelectElement).value } })
}
</script>

<template>
  <div class="site-detail vh-100 d-flex flex-column text-light">
    <header class="d-flex align-items-center gap-2 px-2 pb-2">
      <button type="button" class="btn btn-outline-secondary btn-sm target" @click="goUp(router, modulesPath(props.domain))">Back</button>
      <select v-if="current" class="form-select bg-dark border-secondary text-light target" aria-label="Module" :value="current" @change="choose">
        <option v-for="m in choice" :key="m.jid" :value="m.jid">{{ m.name }}</option>
      </select>
      <h1 v-else class="h6 mb-0 flex-grow-1 text-truncate">{{ title }}</h1>
    </header>
    <main class="flex-grow-1 overflow-auto px-3 pt-2">
      <RouterView />
    </main>
  </div>
</template>

<style scoped>
.site-detail {
  padding-top: calc(0.5rem + env(safe-area-inset-top));
  padding-bottom: calc(0.5rem + env(safe-area-inset-bottom));
  background-color: #111316;
  /* For the views that fill the page. */
  --page-height: 100%;
}
.site-detail :deep(.page-title) {
  display: none !important;
}
.target {
  min-height: 44px;
}
select.target {
  max-width: 24rem;
}
</style>

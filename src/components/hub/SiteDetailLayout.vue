<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BackButton from '@/components/BackButton.vue'
import { modulesPath } from '@/features/hub/siteNav'
import { cameFromBelow, goUp } from '@/utils/navigateBack'

// The pages behind a site's Modules page: the shell, events, settings. (That of a module is SiteModuleView.vue.) No bar, "Back" leads to the modules.
// The views are shared with the old XMPP part (AppLayout.vue), whose titles (`page-title`) are hidden here.
const props = defineProps<{ domain: string }>()
const route = useRoute()
const router = useRouter()

const TITLES: Record<string, string> = { shell: 'Shell', events: 'Events', settings: 'Settings' }
const title = computed(() => TITLES[String(route.name)] ?? '')

// Opened next to a module: back to it.
function back(): void {
  const modules = modulesPath(props.domain)
  if (cameFromBelow(modules)) router.back()
  else goUp(router, modules)
}
</script>

<template>
  <div class="site-detail vh-100 d-flex flex-column text-light">
    <header class="d-flex align-items-center gap-2 px-2 pb-2">
      <BackButton @click="back" />
      <h1 class="h6 mb-0 flex-grow-1 text-truncate">{{ title }}</h1>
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
</style>

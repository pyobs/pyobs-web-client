<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppLayout from '@/components/AppLayout.vue'
import SiteDetailLayout from '@/components/hub/SiteDetailLayout.vue'
import SiteNav from '@/components/hub/SiteNav.vue'
import LoginView from '@/views/LoginView.vue'
import { useXmpp } from '@/composables/useXmpp'
import { usePushNotifications } from '@/composables/usePushNotifications'
import { usePortalNotifications } from '@/features/notifications/usePortalNotifications'
import { useAppLifecycle } from '@/composables/useAppLifecycle'
import { useExitGuard } from '@/composables/useExitGuard'
import { pageOfSite } from '@/router/guard'
import { modulesPath, shellSite, useSiteNav } from '@/features/hub/siteNav'
import { useBreakpoint } from '@/composables/useBreakpoint'
import { useKeyboardAvoidance } from '@/composables/useKeyboardAvoidance'

const { status } = useXmpp()
const route = useRoute()
const router = useRouter()

// The connected site, if its modules are pages of the site. When the connection is lost for good, its Modules page says so.
const site = computed(shellSite)

// The navigation between a site's services: a bar at the bottom on their main pages, in wide windows a rail at the left, on the pages
// behind them too. The shell, events and settings belong to the modules. A large webcam and the form of a reservation have the whole
// screen.
const { layout } = useBreakpoint()
const wide = computed(() => layout.value !== 'phone')
const section = computed(() => route.meta.siteTab ?? (wide.value ? (route.meta.siteSection ?? (route.meta.standalone ? undefined : 'xmpp')) : undefined))
const siteEntries = useSiteNav(() => {
  if (!section.value || route.query.cam || route.query.edit) return ''
  return route.meta.standalone ? String(route.params.domain) : site.value
})
const rail = computed(() => wide.value && siteEntries.value.length > 0)
// Last observations without an archive in the site file belong to the schedule.
const siteTab = computed(() => siteEntries.value.find((e) => e.tab === section.value)?.tab ?? (section.value === 'archive' ? 'schedule' : (section.value ?? 'overview')))
watch(status, (now) => {
  if (now === 'error' && site.value && route.meta.needs?.includes('xmpp')) void router.replace(modulesPath(site.value))
})

// Its pages can come up while the old start screen is open, e.g. when the site file arrives after connecting.
watch([site, () => route.name], ([domain, name]) => {
  const page = status.value === 'connected' || status.value === 'connecting' ? pageOfSite(name, domain) : undefined
  if (page) void router.replace(page)
})

// A no-op on the web (see usePushNotifications.ts) — safe to call
// unconditionally regardless of login state.
onMounted(() => usePushNotifications().initialize())
onMounted(() => usePortalNotifications().initialize(router))
onMounted(() => useAppLifecycle().initialize())

const { showConfirmExit, cancelExit, confirmExit } = useExitGuard()
useKeyboardAvoidance()
</script>

<template>
  <!-- Pages that work without XMPP -->
  <div v-if="route.meta.standalone" :class="{ 'beside-rail': rail }" :style="{ '--site-nav': siteEntries.length && !rail ? '57px' : '0px' }">
    <RouterView />
    <SiteNav v-if="siteEntries.length" :entries="siteEntries" :active="siteTab" :rail="rail" />
  </div>

  <!-- Full-screen spinner while (re)connecting — prevents login-screen flash on reload -->
  <div
    v-else-if="status === 'connecting'"
    class="d-flex align-items-center justify-content-center vh-100"
    style="background-color: #111316"
  >
    <span class="text-muted" style="font-size:0.9rem">
      <span class="spinner-border spinner-border-sm me-2" role="status"></span>
      Connecting…
    </span>
  </div>

  <LoginView v-else-if="status !== 'connected'" />
  <div v-else-if="site" :class="{ 'beside-rail': rail }">
    <SiteDetailLayout :domain="site" />
    <SiteNav v-if="rail" :entries="siteEntries" :active="siteTab" rail />
  </div>
  <AppLayout v-else />

  <!-- Guards against an accidental edge-swipe-back exiting the app from
       Dashboard — see useExitGuard.ts / issue #45. -->
  <div
    v-if="showConfirmExit"
    class="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center"
    style="background-color: rgba(0, 0, 0, 0.6); z-index: 1050"
    @click.self="cancelExit"
  >
    <div class="pyobs-card" style="max-width: 320px">
      <p class="text-light mb-1" style="font-size: 0.9rem">Exit pyobs?</p>
      <!-- A page can't force-close its own tab/PWA (browser security) — "Exit"
           just stops re-arming the guard, so the next back-gesture actually
           goes through instead of asking again. -->
      <p class="text-secondary mb-3" style="font-size: 0.75rem">Swipe back again to actually close.</p>
      <div class="d-flex gap-2">
        <button type="button" class="btn btn-outline-secondary btn-sm flex-fill" @click="cancelExit">Stay</button>
        <button type="button" class="btn btn-danger btn-sm flex-fill" @click="confirmExit">Exit</button>
      </div>
    </div>
  </div>
</template>

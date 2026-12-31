<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppLayout from '@/components/AppLayout.vue'
import SiteDetailLayout from '@/components/hub/SiteDetailLayout.vue'
import SiteNav from '@/components/hub/SiteNav.vue'
import LoginView from '@/views/LoginView.vue'
import { useXmpp } from '@/composables/useXmpp'
import { usePushNotifications } from '@/composables/usePushNotifications'
import { useAppLifecycle } from '@/composables/useAppLifecycle'
import { useExitGuard } from '@/composables/useExitGuard'
import { pageOfSite } from '@/router/guard'
import { modulesPath, shellSite, useSiteNav } from '@/features/hub/siteNav'
import { useKeyboardAvoidance } from '@/composables/useKeyboardAvoidance'

const { status } = useXmpp()
const route = useRoute()
const router = useRouter()

// The bar of a site's services, on their main pages. A large webcam and the form of a reservation have the whole screen.
const siteEntries = useSiteNav(() => (route.meta.siteTab && !route.query.cam && !route.query.edit ? String(route.params.domain) : ''))
// Last observations without an archive in the site file belong to the schedule.
const siteTab = computed(() => (siteEntries.value.some((e) => e.tab === route.meta.siteTab) ? route.meta.siteTab! : 'schedule'))

// The connected site, if its modules are pages of the site. When the connection is lost for good, its Modules page says so.
const site = computed(shellSite)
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
onMounted(() => useAppLifecycle().initialize())

const { showConfirmExit, cancelExit, confirmExit } = useExitGuard()
useKeyboardAvoidance()
</script>

<template>
  <!-- Pages that work without XMPP -->
  <div v-if="route.meta.standalone" :style="{ '--site-nav': siteEntries.length ? '57px' : '0px' }">
    <RouterView />
    <SiteNav v-if="siteEntries.length" :entries="siteEntries" :active="siteTab" />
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
  <SiteDetailLayout v-else-if="site" :domain="site" />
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

<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useXmpp } from '@/composables/useXmpp'
import { useLinkedApps } from '@/composables/useLinkedApps'
import AccountSection from '@/components/AccountSection.vue'
import { useAdminEntry } from '@/features/admin/useAdminSite'
import { useHubEntry } from '@/features/hub/useHubSites'
import { useWeatherEntry } from '@/features/weather/useWeatherEntry'
import { useWebcamEntry } from '@/features/webcams/useWebcamEntry'

const { linkedApps } = useLinkedApps()
// Same "swap to a fallback glyph on load failure" approach as SettingsView.vue's Linked Apps
// section.
const brokenLinkIcons = ref<Record<number, boolean>>({})

// Compact-shell counterpart to the desktop sidebar's "Tools" section —
// everything not on a primary bottom tab (Dashboard, Logs) and not a module
// (Dashboard cards navigate to a module's ModulePageView directly now — see
// specs/plans/2026-09-06-module-page-rework.md — so this no longer needs to
// duplicate module access).
//
// Sign-out lives here too — missed entirely in the first pass (and in the
// mockup before it), since the compact shell has no sidebar to hold it.
const router = useRouter()
const { jid, disconnect } = useXmpp()
const { activeDomain: adminDomain } = useAdminEntry()
const { visible: hubVisible } = useHubEntry()
const { webcamDomain } = useWebcamEntry()
const { weatherDomain } = useWeatherEntry()

function navigate(to: string) {
  router.push(to)
}

function handleLogout() {
  disconnect()
  // replace, not push — same reasoning as LoginView.vue's post-login
  // navigation and AppLayout.vue's own handleLogout: nothing authenticated
  // should be a real back-target from Login once signed out (the router
  // guard would just bounce back to it anyway), so it must become the new
  // root, not sit behind Dashboard/etc.
  router.replace({ name: 'login' })
}
</script>

<template>
  <div>
    <h5 class="text-light fw-semibold mb-3">More</h5>

    <div class="rounded-3" style="background-color:#1a1d21; border:1px solid #2d3035; overflow:hidden">
      <a class="more-row" @click="navigate('/events')">
        <i class="bi bi-broadcast"></i>
        <span class="flex-grow-1">Events</span>
        <i class="bi bi-chevron-right text-secondary" style="font-size:0.8rem"></i>
      </a>
      <a class="more-row" @click="navigate('/shell')">
        <i class="bi bi-terminal"></i>
        <span class="flex-grow-1">Shell</span>
        <i class="bi bi-chevron-right text-secondary" style="font-size:0.8rem"></i>
      </a>
      <a v-if="hubVisible" class="more-row" @click="navigate('/hub')">
        <i class="bi bi-grid"></i>
        <span class="flex-grow-1">Sites</span>
        <i class="bi bi-chevron-right text-secondary" style="font-size:0.8rem"></i>
      </a>
      <a v-if="adminDomain" class="more-row" @click="navigate(`/admin/${adminDomain}`)">
        <i class="bi bi-hdd-network"></i>
        <span class="flex-grow-1">Admin</span>
        <i class="bi bi-chevron-right text-secondary" style="font-size:0.8rem"></i>
      </a>
      <a v-if="weatherDomain" class="more-row" @click="navigate(`/site-weather/${weatherDomain}`)">
        <i class="bi bi-cloud-sun"></i>
        <span class="flex-grow-1">Weather</span>
        <i class="bi bi-chevron-right text-secondary" style="font-size:0.8rem"></i>
      </a>
      <a v-if="webcamDomain" class="more-row" @click="navigate(`/webcams/${webcamDomain}`)">
        <i class="bi bi-camera-video"></i>
        <span class="flex-grow-1">Webcams</span>
        <i class="bi bi-chevron-right text-secondary" style="font-size:0.8rem"></i>
      </a>
      <a class="more-row" @click="navigate('/settings')">
        <i class="bi bi-gear"></i>
        <span class="flex-grow-1">Settings</span>
        <i class="bi bi-chevron-right text-secondary" style="font-size:0.8rem"></i>
      </a>
    </div>

    <div v-if="linkedApps.length > 0" class="rounded-3 mt-3" style="background-color:#1a1d21; border:1px solid #2d3035; overflow:hidden">
      <a v-for="(app, index) in linkedApps" :key="index" class="more-row" :href="app.url">
        <img
          v-if="app.icon && !brokenLinkIcons[index]"
          :src="app.icon"
          alt=""
          width="18"
          height="18"
          style="border-radius:4px"
          @error="brokenLinkIcons[index] = true"
        />
        <i v-else class="bi bi-link-45deg"></i>
        <span class="flex-grow-1">{{ app.label }}</span>
        <i class="bi bi-box-arrow-up-right text-secondary" style="font-size:0.75rem"></i>
      </a>
    </div>

    <AccountSection class="mt-3" />

    <button
      type="button"
      class="more-row w-100 border-0 bg-transparent text-start rounded-3 mt-3"
      style="border:1px solid #2d3035 !important"
      @click="handleLogout"
    >
      <i class="bi bi-box-arrow-left"></i>
      <span class="flex-grow-1 text-truncate">{{ jid }}</span>
      <span class="text-muted" style="font-size:0.8rem">sign out</span>
    </button>
  </div>
</template>

<style scoped>
.more-row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 16px;
  min-height: 56px;
  border-bottom: 1px solid #2d3035;
  color: #e9ecef;
  cursor: pointer;
  text-decoration: none;
}
.more-row:last-child {
  border-bottom: none;
}
.more-row > i:first-child {
  color: #8b929a;
  font-size: 1rem;
  flex-shrink: 0;
}
</style>

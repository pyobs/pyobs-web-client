<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import AccountSection from '@/components/AccountSection.vue'
import SiteCard from '@/components/hub/SiteCard.vue'
import { useKeycloak } from '@/composables/useKeycloak'
import { refreshSitesIfStale } from '@/composables/useSiteRefresh'
import { useHub } from '@/features/hub/useHub'

// The start screen of a signed-in user: one card per site, each read on its own over REST. Needs a
// Keycloak login, not XMPP.
const { list, refreshAll } = useHub()
const { status } = useKeycloak()

const now = ref(Date.now())
let tick: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  tick = setInterval(() => (now.value = Date.now()), 5000)
  // The cards are built from the site files: ask again for those older than an hour.
  refreshSitesIfStale()
})
onUnmounted(() => clearInterval(tick))

const busy = computed(() => list.value.some((entry) => entry.card.refreshing.value))
const needsSignIn = computed(
  () => status.value === 'signedOut' || list.value.some((entry) => entry.card.error.value?.kind === 'signedOut'),
)
</script>

<template>
  <div
    class="vh-100 overflow-auto text-light p-3"
    style="background-color: #111316; padding-top: calc(1rem + env(safe-area-inset-top)) !important"
  >
    <div class="mx-auto" style="max-width: 1100px">
      <div class="d-flex align-items-center gap-2 mb-3">
        <h1 class="h6 mb-0 flex-grow-1">Sites</h1>
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          style="min-height: 36px"
          :disabled="busy"
          aria-label="Refresh"
          @click="refreshAll()"
        >
          <i class="bi bi-arrow-clockwise"></i>
        </button>
        <RouterLink
          :to="{ name: 'login' }"
          class="btn btn-outline-secondary btn-sm d-inline-flex align-items-center"
          style="min-height: 36px"
        >
          Sites
        </RouterLink>
      </div>

      <div v-if="needsSignIn" class="mb-3">
        <p class="text-muted small">Your login has ended. Sign in again to see the sites.</p>
        <AccountSection return-to="/hub" />
      </div>

      <!-- Signed out, the list can be empty only because no login server lists the sites yet. -->
      <p v-if="!needsSignIn && list.length === 0" class="text-muted small">
        None of your sites has admin screens for this app.
      </p>
      <div class="row g-3">
        <div v-for="entry in list" :key="entry.card.domain" class="col-12 col-lg-6">
          <SiteCard :card="entry.card" :site="entry.site" :now="now" />
        </div>
      </div>

      <div v-if="!needsSignIn" class="mt-4" style="max-width: 420px">
        <AccountSection return-to="/hub" />
      </div>
    </div>
  </div>
</template>

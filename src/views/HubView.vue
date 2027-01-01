<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import PageHeader from '@/components/PageHeader.vue'
import PrivacyLink from '@/components/PrivacyLink.vue'
import RefreshButton from '@/components/RefreshButton.vue'
import AccountSection from '@/components/AccountSection.vue'
import AddSiteSheet from '@/components/AddSiteSheet.vue'
import PlainSiteCard from '@/components/hub/PlainSiteCard.vue'
import SiteCard from '@/components/hub/SiteCard.vue'
import { useKeycloak } from '@/composables/useKeycloak'
import { refreshSitesIfStale } from '@/composables/useSiteRefresh'
import { useHub } from '@/features/hub/useHub'
import { useHubSites } from '@/features/hub/useHubSites'

// "Sites", the start screen of someone with a pyobs account: all saved sites, to open, add and edit them. One card per site, each read on its
// own over REST (needs the Keycloak login, not XMPP). The page itself needs no login and works offline.
const { list, refreshAll } = useHub()
const { domains } = useHubSites()
// The list has the site connected last first. Nothing changes places while the page is open, and a new site comes first.
const atStart = domains.value
const cards = computed(() =>
  [...domains.value.filter((d) => !atStart.includes(d)), ...atStart.filter((d) => domains.value.includes(d))].map((domain) => ({
    domain,
    entry: list.value.find((e) => e.card.domain === domain),
  })),
)
const adding = ref(false)
const appVersion = __APP_VERSION__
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
      <PageHeader class="mb-3" title="Sites" :back="false">
        <button type="button" class="header-button tool" aria-label="Add a site" title="Add a site" @click="adding = true">
          <i class="bi bi-plus-lg" aria-hidden="true"></i>
        </button>
        <RefreshButton :disabled="busy" @click="refreshAll()" />
      </PageHeader>

      <div v-if="needsSignIn" class="mb-3">
        <p class="text-muted small">Your login has ended. Sign in again to see the state of the sites.</p>
        <AccountSection return-to="/hub" />
      </div>

      <p v-if="cards.length === 0" class="text-muted small">No sites yet. Add one with the plus sign above.</p>
      <div class="row g-3">
        <div v-for="{ domain, entry } in cards" :key="domain" class="col-12 col-lg-6">
          <div class="position-relative h-100">
            <SiteCard v-if="entry" :card="entry.card" :site="entry.site" :now="now" />
            <PlainSiteCard v-else :domain="domain" />
            <RouterLink :to="`/edit-site/${encodeURIComponent(domain)}`" class="header-button tool edit" aria-label="Site settings" title="Site settings" :data-testid="`edit-${domain}`">
              <i class="bi bi-gear" aria-hidden="true"></i>
            </RouterLink>
          </div>
        </div>
      </div>

      <div v-if="!needsSignIn" class="mt-4" style="max-width: 420px">
        <AccountSection return-to="/hub" />
      </div>
      <PrivacyLink />
      <div class="text-center text-muted mt-2" style="font-size: 0.68rem">v{{ appVersion }}</div>
    </div>
    <AddSiteSheet v-if="adding" @close="adding = false" @added="adding = false" />
  </div>
</template>

<style scoped src="../components/headerButton.css"></style>
<style scoped>
.tool {
  color: #adb5bd;
}
.edit {
  position: absolute;
  top: 10px;
  right: 2px;
}
</style>

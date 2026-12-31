<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BackButton from '@/components/BackButton.vue'
import AccountSection from '@/components/AccountSection.vue'
import ModulesMenu from '@/components/hub/ModulesMenu.vue'
import ConnectCard from '@/components/modules/ConnectCard.vue'
import SiteModuleList from '@/components/modules/SiteModuleList.vue'
import { useBreakpoint } from '@/composables/useBreakpoint'
import { useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { useXmpp } from '@/composables/useXmpp'
import { hasOverview, logsPath, modulesPath, reservationsPath, siteHome } from '@/features/hub/siteNav'
import { useOpenModule } from '@/features/modules/openModule'
import { useSiteModules } from '@/features/modules/useSiteModules'
import { goUp, leaveSplit } from '@/utils/navigateBack'

// The modules of a site: their processes from web-admin (Keycloak login), and what they do from XMPP. Either may be missing or down,
// and neither waits for the other. In wide windows the open module is next to it (SiteSplit.vue).
const route = useRoute()
const router = useRouter()
const domain = String(route.params.domain).toLowerCase()
const { disconnect } = useXmpp()
const { loginsOf, findSite } = useSiteList()
const { getSite, refreshStale } = useSites()
const { admin, hasAdmin, notice, processes, hostsAway, refresh, refreshing, ageOf, here, merged } = useSiteModules(domain, { live: true })

const name = computed(() => findSite(domain)?.label || getSite(domain).site?.name || domain)
const known = computed(() => hasOverview(domain))
const looked = ref(false)
onMounted(() => void refreshStale(domain).then(() => (looked.value = true)))

// Without XMPP in the site file or a login there is nothing to connect to, if web-admin has a list.
const canConnect = computed(() => !here.value && (!processes.value || loginsOf(domain).length > 0 || getSite(domain).site?.xmpp !== undefined))

const { item: chosen } = useOpenModule(merged)
const { layout } = useBreakpoint()
function back(): void {
  const home = siteHome(domain)
  if (layout.value !== 'split') return void goUp(router, home)
  // The module next to the list may have been opened from the logs or a reservation.
  const also = chosen.value ? [logsPath(domain), reservationsPath(domain)] : []
  void leaveSplit(router, modulesPath(domain), () => goUp(router, home, ...also))
}

const only = ref('')
const manyHosts = computed(() => processes.value && admin.hosts.value.length > 1)
const shown = computed(() => (only.value && manyHosts.value ? merged.value.filter((m) => m.process?.host === only.value) : merged.value))
</script>

<template>
  <div class="screen text-light">
    <div class="mx-auto" style="max-width: 720px">
      <div class="d-flex align-items-center gap-2 mb-2">
        <BackButton @click="back" />
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">Modules, {{ name }}</h1>
        <button
          v-if="hasAdmin"
          type="button"
          class="btn btn-outline-secondary btn-sm target square"
          aria-label="Refresh"
          :disabled="refreshing || (admin.loading.value && !admin.error.value)"
          @click="refresh"
        >
          <i class="bi bi-arrow-clockwise" aria-hidden="true"></i>
        </button>
        <ModulesMenu v-if="here" @disconnect="disconnect" />
      </div>

      <p v-if="!known" class="text-muted small" data-testid="modules-unknown">{{ looked ? 'This site has no pages in this app.' : 'Loading…' }}</p>
      <template v-else>
        <ConnectCard
          v-if="canConnect"
          :domain="domain"
          :text="processes ? 'Connect to see what the modules do, and to control them.' : 'Connect to see and control the modules of this site.'"
        />

        <!-- What web-admin has to say -->
        <p v-if="notice === 'loading'" class="small text-muted" role="status">
          <span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Reading admin…
        </p>
        <div v-else-if="notice === 'signIn'" class="mb-3">
          <p class="small text-muted mb-2">Sign in to see and control the processes of the modules.</p>
          <AccountSection :return-to="route.fullPath" />
        </div>
        <p v-else-if="notice === 'forbidden'" class="alert alert-secondary py-2 small">Your account has no admin access at {{ name }}.</p>
        <p v-else-if="notice === 'down'" class="alert alert-warning py-2 small">Admin is not available at {{ name }} right now.</p>
        <p v-else-if="notice === 'stale'" class="alert alert-warning py-2 small">
          Admin can't be read right now (data from {{ ageOf(admin.lastUpdated.value) }}).
        </p>
        <p v-for="h in hostsAway" :key="h.name" class="alert alert-warning py-2 small">
          {{ h.label }} can't be read right now<template v-if="admin.hostUpdated.value[h.name]"> (data from {{ ageOf(admin.hostUpdated.value[h.name]) }})</template>.
        </p>

        <div v-if="processes && notice === 'none'" class="d-flex flex-wrap align-items-baseline gap-2 mb-2 small" data-testid="modules-counts">
          <span class="text-success">{{ admin.counts.value.running }} running</span>
          <span v-if="admin.counts.value.problems" class="text-danger">{{ admin.counts.value.problems }} with problems</span>
          <span class="text-secondary">{{ admin.counts.value.stopped }} stopped</span>
          <span class="text-muted ms-auto">updated {{ ageOf(admin.lastUpdated.value) }}</span>
        </div>
        <div v-if="manyHosts" class="d-flex flex-wrap gap-2 mb-3">
          <button
            v-for="h in [{ name: '', label: 'All' }, ...admin.hosts.value]"
            :key="h.name"
            type="button"
            class="btn btn-sm target"
            :class="only === h.name ? 'btn-primary' : 'btn-outline-secondary'"
            :aria-pressed="only === h.name"
            @click="only = h.name"
          >
            {{ h.label }}
          </button>
        </div>

        <SiteModuleList v-if="shown.length" data-testid="modules-list" :domain="domain" :modules="shown" :live="here" :hosts="manyHosts" :chosen="chosen?.key" />
        <p v-else-if="here || (processes && notice === 'none')" class="text-muted small" data-testid="modules-list">No modules online.</p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.screen {
  height: 100vh;
  overflow: auto;
  padding: calc(0.5rem + env(safe-area-inset-top)) 0.5rem calc(0.5rem + env(safe-area-inset-bottom) + var(--site-nav, 0px));
  background-color: #111316;
}
.target {
  min-height: 44px;
}
.square {
  min-width: 44px;
}
</style>

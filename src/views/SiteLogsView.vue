<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AccountSection from '@/components/AccountSection.vue'
import AdminLogPanel from '@/components/site-logs/AdminLogPanel.vue'
import XmppLogPanel from '@/components/site-logs/XmppLogPanel.vue'
import { useKeycloak } from '@/composables/useKeycloak'
import { domainOf, useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { useXmpp } from '@/composables/useXmpp'
import { useAdmin } from '@/features/admin/useAdmin'
import { adminAvailability, hasAdminFeature, siteAdminApi } from '@/features/admin/useAdminSite'
import { hasOverview, modulesPath, siteHome } from '@/features/hub/siteNav'
import { pickLogSource, type LogReason } from '@/features/site-logs/logSource'
import { goUp, leave } from '@/utils/navigateBack'

// The logs of a site: from its web-admin, or live from its modules (XMPP), see features/site-logs/logSource.ts.
const route = useRoute()
const router = useRouter()
const domain = String(route.params.domain).toLowerCase()
const admin = useAdmin(domain)
const { getSite } = useSites()
const { status, jid } = useXmpp()
const { findSite, loginsOf } = useSiteList()
const site = computed(() => getSite(domain).site)
const siteName = computed(() => findSite(domain)?.label || site.value?.name || domain)

// While reconnecting, the lines stay.
const connected = computed(() => ['connected', 'connecting'].includes(status.value) && domainOf(jid.value) === domain)

// What web-admin said when it was asked for the logs. A new login asks again.
const refused = ref<'signedOut' | 'forbidden' | null>(null)
watch(useKeycloak().status, (now) => now === 'signedIn' && (refused.value = null))
const problem = computed(() => {
  const kind = admin.error.value?.kind
  return kind === 'signedOut' || kind === 'forbidden' ? kind : refused.value
})

const wantsLive = ref(false)
const source = computed(() =>
  pickLogSource({
    wantsLive: wantsLive.value,
    connected: connected.value,
    hasAdmin: siteAdminApi(domain) !== null,
    loading: admin.loading.value,
    admin: adminAvailability(domain),
    allLogs: hasAdminFeature(domain, 'all_logs'),
    problem: problem.value,
    failed: admin.error.value !== null && Object.keys(admin.modules.value).length === 0,
  }),
)

const REASONS: Record<LogReason, () => string> = {
  noAdmin: () => `${siteName.value} has no admin service for this app.`,
  old: () => `${siteName.value} can't show all logs in this app. Its web-admin may be too old (2.11.0 is needed).`,
  forbidden: () => `Your account has no admin access at ${siteName.value}.`,
}

// The Modules page is part of the app only, for the sites on the hub.
const canConnect = computed(() => hasOverview(domain) && (site.value?.xmpp !== undefined || loginsOf(domain).length > 0))

function back(): void {
  if (hasOverview(domain)) leave(router, siteHome(domain))
  else goUp(router, `/admin/${encodeURIComponent(domain)}`)
}
</script>

<template>
  <div class="screen d-flex flex-column text-light">
    <div class="d-flex align-items-center gap-2 mb-2">
      <button type="button" class="btn btn-outline-secondary btn-sm" style="min-height: 36px" @click="back">Back</button>
      <h1 class="h6 mb-0 flex-grow-1 text-truncate">Logs · {{ siteName }}</h1>
    </div>

    <p v-if="source.show === 'loading'" class="text-muted small">
      <span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…
    </p>

    <AdminLogPanel v-else-if="source.show === 'admin'" :domain="domain" :admin="admin" @problem="refused = $event">
      <template v-if="connected" #failure>
        <button type="button" class="btn btn-outline-dark btn-sm target flex-shrink-0" @click="wantsLive = true">Show live logs</button>
      </template>
    </AdminLogPanel>

    <template v-else-if="source.show === 'live'">
      <div v-if="source.chosen" class="d-flex align-items-center gap-2 mb-1 small">
        <span class="flex-grow-1">Live logs from the modules</span>
        <button type="button" class="btn btn-outline-secondary btn-sm target" @click="wantsLive = false">Back to the admin logs</button>
      </div>
      <p v-else-if="source.reason !== 'noAdmin'" class="text-muted small mb-1">{{ REASONS[source.reason]() }}</p>
      <XmppLogPanel />
    </template>

    <template v-else>
      <div v-if="source.show === 'signIn'">
        <p class="text-muted small">Your login has ended. Sign in again to see the logs.</p>
        <AccountSection :return-to="route.fullPath" />
      </div>
      <div v-else-if="source.show === 'down'" class="alert alert-secondary small">Admin is not available at {{ siteName }} right now.</div>
      <div v-else-if="source.show === 'none'" class="alert small" :class="source.reason === 'forbidden' ? 'alert-warning' : 'alert-secondary'">
        {{ REASONS[source.reason]() }}
        <template v-if="canConnect">Connect to its modules to see their live logs.</template>
      </div>

      <button v-if="source.show !== 'none' && connected" type="button" class="btn btn-outline-secondary target mt-2" @click="wantsLive = true">
        Show live logs
      </button>
      <button
        v-else-if="source.show === 'none' && canConnect"
        type="button"
        class="btn btn-primary target"
        @click="router.replace(modulesPath(domain))"
      >
        Connect
      </button>
    </template>
  </div>
</template>

<style scoped>
.screen {
  height: 100vh;
  padding: calc(1rem + env(safe-area-inset-top)) 1rem calc(0.5rem + env(safe-area-inset-bottom) + var(--site-nav, 0px));
  overflow: auto;
  background-color: #111316;
}
.target {
  min-height: 44px;
}
</style>

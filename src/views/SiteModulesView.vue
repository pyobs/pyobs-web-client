<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AccountSection from '@/components/AccountSection.vue'
import ModulesMenu from '@/components/hub/ModulesMenu.vue'
import SiteModuleList from '@/components/modules/SiteModuleList.vue'
import { useConnectionWatch } from '@/composables/useConnectionWatch'
import { useModuleStates } from '@/composables/useModuleStates'
import { domainOf, useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { useXmpp } from '@/composables/useXmpp'
import { formatAge } from '@/features/admin/format'
import { useAdmin } from '@/features/admin/useAdmin'
import { adminAvailability, checkAdmin, siteAdminApi } from '@/features/admin/useAdminSite'
import { hasOverview, siteHome } from '@/features/hub/siteNav'
import { adminNotice, mergeModules, type AdminSide, type XmppSide } from '@/features/modules/mergeModules'
import { goUp } from '@/utils/navigateBack'

// The modules of a site: their processes from web-admin (Keycloak login), and what they do from XMPP. Either may be missing or down,
// and neither waits for the other. The app holds one XMPP connection at a time, so it may be to another site.
const route = useRoute()
const router = useRouter()
const domain = String(route.params.domain).toLowerCase()
const { status, jid, errorMessage, connectedAt, modules, disconnect } = useXmpp()
const { loginsOf, findLogin, findSite } = useSiteList()
const { getSite, refreshStale } = useSites()

const nameOf = (d: string): string => findSite(d)?.label || getSite(d).site?.name || d
const known = computed(() => hasOverview(domain))
const looked = ref(false)
onMounted(() => void refreshStale(domain).then(() => (looked.value = true)))

const logins = computed(() => loginsOf(domain))
const connectedTo = computed(() => (status.value === 'connected' ? domainOf(jid.value) : ''))
const here = computed(() => connectedTo.value === domain)
const elsewhere = computed(() => connectedTo.value !== '' && !here.value)
const failed = computed(() => (status.value === 'error' && domainOf(jid.value) === domain ? errorMessage.value : ''))

// ── web-admin
const admin = useAdmin(domain)
const now = ref(Date.now())
let tick: ReturnType<typeof setInterval> | undefined
onMounted(() => (tick = setInterval(() => (now.value = Date.now()), 5000)))
onUnmounted(() => clearInterval(tick))
const ageOf = (date: Date | null | undefined): string => (date ? formatAge((now.value - date.getTime()) / 1000) : '')

const hasAdmin = computed(() => siteAdminApi(domain) !== null)
const hasData = computed(() => Object.keys(admin.modules.value).length > 0)
const notice = computed(() =>
  adminNotice({
    hasAdmin: hasAdmin.value,
    incompatible: adminAvailability(domain) === 'incompatible',
    loading: admin.loading.value,
    error: admin.error.value?.kind ?? null,
    hasData: hasData.value,
  }),
)
const processes = computed(() => hasData.value && notice.value !== 'forbidden' && notice.value !== 'signIn')
// One host is away, the others are not.
const hostsAway = computed(() =>
  notice.value === 'none' && processes.value ? admin.hosts.value.filter((h) => h.name in admin.hostErrors.value) : [],
)
const refreshing = ref(false)
async function refresh(): Promise<void> {
  refreshing.value = true
  if (admin.error.value) await checkAdmin(domain, { force: true })
  await admin.refresh()
  refreshing.value = false
}

// ── XMPP
useConnectionWatch()
const { stateOf } = useModuleStates(() => (here.value ? modules.value : []))
const xmppSide = computed((): XmppSide | null =>
  here.value || domainOf(jid.value) === domain
    ? {
        modules: modules.value.map((m) => ({ jid: m.jid, name: m.name, live: stateOf(m.jid) })),
        stale: !here.value,
        connectedForS: (now.value - (connectedAt.value ?? now.value)) / 1000,
      }
    : null,
)
// Without XMPP in the site file, a login or web-admin's list there is nothing to connect to.
const canConnect = computed(() => !here.value && (!processes.value || logins.value.length > 0 || getSite(domain).site?.xmpp !== undefined))

// ── Both
const adminSide = computed((): AdminSide | null =>
  processes.value
    ? {
        hosts: admin.hosts.value,
        modules: admin.modules.value,
        stale: new Set(notice.value === 'stale' ? admin.hosts.value.map((h) => h.name) : hostsAway.value.map((h) => h.name)),
      }
    : null,
)
const merged = computed(() => mergeModules(adminSide.value, xmppSide.value))
const only = ref('')
const manyHosts = computed(() => processes.value && admin.hosts.value.length > 1)
const shown = computed(() => (only.value && manyHosts.value ? merged.value.filter((m) => m.process?.host === only.value) : merged.value))

// The login screen takes the saved password or asks for it. It only opens without a connection; disconnecting also clears
// a failed attempt, so that the saved password is tried again.
function connect(login: string): void {
  disconnect()
  void router.push({ name: 'login', query: { connect: login } })
}
function addLogin(): void {
  disconnect()
  void router.push({ name: 'login', query: { site: domain } })
}
</script>

<template>
  <div class="screen text-light">
    <div class="mx-auto" style="max-width: 720px">
      <div class="d-flex align-items-center gap-2 mb-2">
        <button type="button" class="btn btn-outline-secondary btn-sm target" @click="goUp(router, siteHome(domain))">Back</button>
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">Modules, {{ nameOf(domain) }}</h1>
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
        <div v-if="canConnect" class="pyobs-card mb-3" data-testid="modules-card">
          <p v-if="status === 'connecting'" class="mb-0 text-muted" role="status">
            <span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Connecting…
          </p>

          <template v-else>
            <p v-if="elsewhere" class="small">Connected to {{ nameOf(connectedTo) }}. The app can only be connected to one site.</p>
            <p v-else class="small text-muted">
              {{ processes ? 'Connect to see what the modules do, and to control them.' : 'Connect to see and control the modules of this site.' }}
            </p>
            <p v-if="failed" class="small text-danger" role="alert">{{ failed }}</p>

            <div v-for="(login, i) in logins" :key="login.jid" :class="{ 'mt-3': i }">
              <p class="mb-1 small login">
                <template v-if="login.label">{{ login.label }}, </template>{{ login.jid }}
              </p>
              <button type="button" class="btn w-100 target" :class="i ? 'btn-outline-secondary' : 'btn-primary'" @click="connect(login.jid)">
                {{ elsewhere ? 'Disconnect and connect here' : 'Connect' }}
              </button>
            </div>
            <button v-if="!logins.length" type="button" class="btn btn-primary w-100 target" @click="addLogin">
              {{ elsewhere ? 'Disconnect and add login' : 'Add login' }}
            </button>
          </template>
        </div>

        <!-- What web-admin has to say -->
        <p v-if="notice === 'loading'" class="small text-muted" role="status">
          <span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Reading admin…
        </p>
        <div v-else-if="notice === 'signIn'" class="mb-3">
          <p class="small text-muted mb-2">Sign in to see and control the processes of the modules.</p>
          <AccountSection :return-to="route.fullPath" />
        </div>
        <p v-else-if="notice === 'forbidden'" class="alert alert-secondary py-2 small">Your account has no admin access at {{ nameOf(domain) }}.</p>
        <p v-else-if="notice === 'down'" class="alert alert-warning py-2 small">Admin is not available at {{ nameOf(domain) }} right now.</p>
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

        <SiteModuleList v-if="shown.length" data-testid="modules-list" :domain="domain" :modules="shown" :live="here" :hosts="manyHosts" />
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
.login {
  overflow-wrap: anywhere;
}
</style>

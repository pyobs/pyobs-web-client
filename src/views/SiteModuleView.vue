<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AccountSection from '@/components/AccountSection.vue'
import ProcessControls from '@/components/admin/ProcessControls.vue'
import ProcessLogs from '@/components/admin/ProcessLogs.vue'
import ConnectCard from '@/components/modules/ConnectCard.vue'
import ModuleWidgets from '@/components/modules/ModuleWidgets.vue'
import { useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { useXmpp } from '@/composables/useXmpp'
import { formatUptime } from '@/features/admin/format'
import { logsPath, modulesPath, reservationsPath } from '@/features/hub/siteNav'
import { SEEN_AFTER_CONNECT_S, SEEN_AFTER_START_S } from '@/features/modules/mergeModules'
import { modulePage } from '@/features/modules/modulePage'
import { useSiteModules } from '@/features/modules/useSiteModules'
import { widgetsForModule } from '@/moduleWidgets'
import { goUp } from '@/utils/navigateBack'

// One module of a site: its controls, if it is on XMPP, and its process, if web-admin has it. Either works while the other is down.
// Two kinds of "Stop" meet here: that of a roof halts the roof, that of its process leaves it without control. So the process has a
// section of its own that is folded up while there is something to operate, and its buttons say what they are for.
const route = useRoute()
const router = useRouter()
const domain = String(route.params.domain).toLowerCase()
const { modules, status } = useXmpp()
const { admin, hasAdmin, notice, ageOf, here, connectedForS, hostsAway, merged } = useSiteModules(domain, { live: false })
const siteName = computed(() => useSiteList().findSite(domain)?.label || useSites().getSite(domain).site?.name || domain)

const param = (name: string): string => String(route.params[name] ?? '')
const host = computed(() => param('host'))
const user = computed(() => param('user').toLowerCase())
// The account of the process in the address, once known: when the admin login ends, the controls must stay.
const known = ref<{ process: string; user: string } | null>(null)
const address = computed(() => (host.value ? `${host.value}/${param('module')}` : ''))
const item = computed(() => {
  const byProcess = host.value ? merged.value.find((m) => m.process?.host === host.value && m.process.name === param('module')) : undefined
  const account = host.value ? (known.value?.process === address.value ? known.value.user : '') : user.value
  return byProcess ?? (account ? merged.value.find((m) => m.user === account) : undefined) ?? null
})
watch(
  item,
  (m) => {
    if (host.value && m?.process && m.user) known.value = { process: address.value, user: m.user }
  },
  { immediate: true },
)
const title = computed(() => item.value?.name ?? (host.value ? param('module') : param('user')))

// ── The menu in the title: all modules of the list
const choices = computed(() => [...merged.value].sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key)))
const twice = (name: string): boolean => choices.value.filter((m) => m.name === name).length > 1
function choose(event: Event): void {
  const chosen = merged.value.find((m) => m.key === (event.target as HTMLSelectElement).value)
  if (chosen) void router.replace(modulePage(domain, chosen))
}

// ── Controls
const online = computed(() => (here.value && item.value?.jid ? (modules.value.find((m) => m.jid === item.value!.jid) ?? null) : null))
const hasWidgets = computed(() => online.value !== null && widgetsForModule(online.value).length > 0)
const process = computed(() => {
  const p = item.value?.process
  return p ? (admin.modules.value[p.host]?.find((m) => m.name === p.name) ?? null) : null
})
const processStale = computed(() => item.value?.process?.stale ?? false)
const alive = computed(() => ['running', 'starting', 'stopping'].includes(process.value?.status ?? ''))
// It needs a moment after connecting and after its start.
const waiting = computed(
  () =>
    here.value && !online.value &&
    (connectedForS.value < SEEN_AFTER_CONNECT_S ||
      (process.value !== null && alive.value && !processStale.value && (process.value.stats?.uptimeSeconds ?? 0) < SEEN_AFTER_START_S)),
)
const noControls = computed((): string => {
  if (online.value) return hasWidgets.value ? '' : 'This module has no controls.'
  if (process.value && !processStale.value && !alive.value) return 'The process is not running, so there are no controls.'
  if (process.value && item.value?.user === null) return 'No XMPP account of its own is known for this module, so there are no controls.'
  if (!item.value && host.value && notice.value === 'loading') return ''
  if (!item.value && host.value && notice.value !== 'none') return 'Without admin the app cannot tell which module this is. The list shows all that are on XMPP.'
  if (waiting.value) return 'Waiting for the module on XMPP…'
  return 'Not seen on XMPP, so there are no controls.'
})
function selectTab(tab: string): void {
  void router.replace({ name: route.name!, params: { ...route.params, tab } })
}

// A command sent just before the connection was lost gets no answer any more, and its message went with the controls.
const lost = ref(false)
let hadControls = false
watch(status, (now, before) => {
  if (before === 'connected' && online.value === null && now !== 'connected' && hadControls) lost.value = true
})
watch(hasWidgets, (now, before) => (hadControls = now || (before ?? false)), { immediate: true, flush: 'sync' })

// ── Process
// Open when there is nothing to operate, or the process needs it. It never folds up by itself: the controls may come back while
// somebody reads the logs.
const open = ref(false)
const settled = computed(() => !here.value || online.value !== null || !waiting.value)
watch(
  () => [item.value?.key, process.value !== null && (!alive.value || (settled.value && !hasWidgets.value))] as const,
  ([key, needed], before) => {
    if (before && key !== before[0] && before[0] !== undefined) {
      open.value = false
      lost.value = false
    }
    if (needed) open.value = true
  },
  { immediate: true },
)
const hostAway = computed(() => hostsAway.value.find((h) => h.name === item.value?.process?.host) ?? null)
const summary = computed(() => {
  if (!process.value) return ''
  const uptime = process.value.stats?.uptimeSeconds
  const state = process.value.restarting ? 'restarting' : process.value.status
  return `${state}${uptime === undefined || processStale.value ? '' : `, up ${formatUptime(uptime)}`}`
})
</script>

<template>
  <div class="screen text-light">
    <div class="mx-auto" style="max-width: 800px">
      <header class="d-flex align-items-center gap-2 mb-3">
        <button type="button" class="btn btn-outline-secondary btn-sm target" @click="goUp(router, modulesPath(domain), logsPath(domain), reservationsPath(domain))">Back</button>
        <select v-if="item" class="form-select bg-dark border-secondary text-light target" aria-label="Module" :value="item.key" @change="choose">
          <option v-for="m in choices" :key="m.key" :value="m.key">{{ m.name }}{{ twice(m.name) && m.process ? ` (${m.process.hostLabel})` : '' }}</option>
        </select>
        <h1 v-else class="h6 mb-0 flex-grow-1 text-truncate">{{ title }}</h1>
      </header>

      <section aria-label="Controls" data-testid="module-controls" class="mb-3">
        <p v-if="lost" class="alert alert-warning py-2 small" role="status">
          The connection was lost. A command sent just before may still have been carried out.
        </p>
        <ModuleWidgets v-if="online && hasWidgets" :key="online.jid" :module="online" :tab="param('tab')" @select="selectTab" />
        <ConnectCard v-else-if="!here" :domain="domain" text="Connect to see what the module does, and to control it." />
        <p v-else class="small text-muted mb-0">{{ noControls }}</p>
      </section>

      <section v-if="hasAdmin && (process || notice !== 'none' || !item?.process)" aria-label="Process" data-testid="module-process" class="process">
        <button v-if="process" type="button" class="head" :aria-expanded="open" @click="open = !open">
          <span class="title">Process</span>
          <span class="flex-grow-1 text-truncate small text-muted" :class="{ 'opacity-50': processStale }">
            {{ summary }}<template v-if="admin.hosts.value.length > 1"> · {{ item?.process?.hostLabel }}</template>
          </span>
          <i class="bi" :class="open ? 'bi-chevron-up' : 'bi-chevron-down'" aria-hidden="true"></i>
        </button>
        <div v-else class="head"><span class="title">Process</span></div>

        <div class="body">
          <p v-if="notice === 'loading'" class="small text-muted mb-2" role="status">
            <span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Reading admin…
          </p>
          <template v-else-if="notice === 'signIn'">
            <p class="small text-muted mb-2">Sign in to see and control the process.</p>
            <AccountSection :return-to="route.fullPath" />
          </template>
          <p v-else-if="notice === 'forbidden'" class="small text-muted mb-2">Your account has no admin access at {{ siteName }}.</p>
          <p v-else-if="notice === 'down'" class="alert alert-warning py-2 small mb-2">Admin is not available at {{ siteName }} right now.</p>
          <p v-else-if="processStale" class="alert alert-warning py-2 small mb-2">
            {{ hostAway ? `${hostAway.label} can't` : "Admin can't" }} be read right now (data from
            {{ ageOf(admin.hostUpdated.value[item!.process!.host]) }}).
          </p>
          <p v-else-if="!process" class="small text-muted mb-2">{{ host ? `This module is not known on ${host}.` : 'Admin does not know this module.' }}</p>

          <template v-if="process && open">
            <ProcessControls
              :key="item!.key"
              :class="{ 'opacity-50': processStale }"
              :admin="admin"
              :host="item!.process!.host"
              :module="process"
              :disabled="processStale"
              explicit
            />
            <ProcessLogs :key="`logs ${item!.key}`" :admin="admin" :host="item!.process!.host" :name="process.name" />
          </template>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.screen {
  height: 100vh;
  overflow: auto;
  padding: calc(0.5rem + env(safe-area-inset-top)) 0.5rem calc(0.5rem + env(safe-area-inset-bottom));
  background-color: #111316;
}
.target {
  min-height: 44px;
}
select.target {
  max-width: 24rem;
}
.process {
  margin-top: 1.5rem;
  border: 1px solid #2d3035;
  border-radius: 0.5rem;
}
.head {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  min-height: 48px;
  padding: 0.25rem 0.75rem;
  border: 0;
  background: none;
  color: inherit;
  text-align: left;
}
.title {
  font-size: 0.7rem;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #8b929a;
}
.body {
  padding: 0 0.75rem;
}
.body:not(:empty) {
  padding-bottom: 0.5rem;
}
</style>

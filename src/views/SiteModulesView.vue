<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ModuleList from '@/components/ModuleList.vue'
import ModulesMenu from '@/components/hub/ModulesMenu.vue'
import { domainOf, useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { useXmpp } from '@/composables/useXmpp'
import { hasOverview, siteHome } from '@/features/hub/siteNav'
import { goUp } from '@/utils/navigateBack'

// The modules of a site, which need an XMPP connection, or the way to connect. The app holds one connection at a time, so it
// may be to another site.
const route = useRoute()
const router = useRouter()
const domain = String(route.params.domain).toLowerCase()
const { status, jid, errorMessage, disconnect } = useXmpp()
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
        <ModulesMenu v-if="here" @disconnect="disconnect" />
      </div>

      <p v-if="!known" class="text-muted small" data-testid="modules-unknown">{{ looked ? 'This site has no pages in this app.' : 'Loading…' }}</p>
      <ModuleList v-else-if="here" data-testid="modules-list" />
      <div v-else class="pyobs-card" data-testid="modules-card">
        <p v-if="status === 'connecting'" class="mb-0 text-muted" role="status">
          <span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Connecting…
        </p>

        <template v-else>
          <p v-if="elsewhere" class="small">Connected to {{ nameOf(connectedTo) }}. The app can only be connected to one site.</p>
          <p v-else class="small text-muted">Connect to see and control the modules of this site.</p>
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
.login {
  overflow-wrap: anywhere;
}
</style>

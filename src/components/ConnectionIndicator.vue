<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { panelAsked, useConnectionInfo } from '@/composables/useConnectionInfo'
import { bareJid, useSiteConnect } from '@/composables/useSiteConnect'
import { domainOf, useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { useXmpp } from '@/composables/useXmpp'
import { xmppSignOut } from '@/composables/useXmppSignOut'
import { inSiteShell, modulesPath } from '@/features/hub/siteNav'

// Whether the app is connected, and to which site, on every page (PageHeader.vue and AppLayout.vue). A tap shows the details, and is the way to
// connect and disconnect.
const route = useRoute()
const router = useRouter()
const { jid, errorMessage, disconnect } = useXmpp()
const { findLogin, logins, loginsOf } = useSiteList()
const { connecting, failed, connectTo, askPassword, addLogin } = useSiteConnect()
const { status, domain, name, nameOf, pageDomain, elsewhere, atModules, relevant } = useConnectionInfo()

// Every state has a shape of its own, not only a colour.
const look = computed(() => {
  if (status.value === 'connected') return { icon: 'bi-wifi', tone: elsewhere.value ? 'text-warning' : 'text-success', text: 'Connected' }
  if (status.value === 'error') return { icon: 'bi-exclamation-circle', tone: 'text-danger', text: errorMessage.value || 'The connection failed.' }
  if (status.value === 'connecting') return { icon: '', tone: 'text-muted', text: 'Connecting…' }
  return { icon: 'bi-wifi-off', tone: 'text-muted', text: 'Not connected' }
})
const label = computed(() => `XMPP: ${look.value.text}${name.value ? `, ${name.value}` : ''}`)
const login = computed(() => findLogin(jid.value)?.label)
// Its settings, e.g. the VFS endpoints.
const editPath = computed(() => {
  const saved = findLogin(jid.value)
  return saved && route.name !== 'edit-login' ? `/edit-login/${encodeURIComponent(saved.jid)}` : ''
})

const modules = computed(() => {
  if (status.value !== 'connected') return ''
  const path = inSiteShell(domain.value) ? modulesPath(domain.value) : '/'
  return path === route.path ? '' : path
})

// What can be connected from here: the logins of the site whose page is open, elsewhere those of all sites. Always in the same order, the list of
// logins has the last one used first. Only without a connection: to change to another site, one disconnects first.
const free = computed(() => connecting.value === '' && (status.value === 'disconnected' || status.value === 'error'))
const needed = computed(() => route.meta.needs?.includes('xmpp') ?? false)
const choices = computed(() => {
  if (!free.value) return []
  const all = (pageDomain.value ? loginsOf(pageDomain.value) : logins.value).map((l) => ({ jid: bareJid(l.jid), label: l.label, site: domainOf(l.jid) }))
  return all
    .map((l) => ({ ...l, name: nameOf(l.site), several: all.filter((o) => o.site === l.site).length > 1 }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.jid.localeCompare(b.jid))
})
const canAdd = computed(
  () => free.value && pageDomain.value !== '' && loginsOf(pageDomain.value).length === 0 &&
    (useSites().getSite(pageDomain.value).site?.xmpp !== undefined || atModules.value),
)
// It stays open to show what happens.
async function start(login: string): Promise<void> {
  panel.value?.focus()
  await connectTo(login)
  if (status.value === 'connected') close()
}

// On top of everything, or a narrow column (the sidebar, a list next to its detail) would cut it off.
const WIDTH = 280
const GAP = 8
const open = ref(false)
const button = ref<HTMLElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const place = ref({ top: '0', left: '0', width: `${WIDTH}px` })
function show(): void {
  if (!button.value) return
  const at = button.value.getBoundingClientRect()
  const left = Math.max(GAP, Math.min(at.right - WIDTH, window.innerWidth - WIDTH - GAP))
  place.value = { top: `${Math.max(GAP, at.bottom + 4)}px`, left: `${left}px`, width: `${WIDTH}px` }
  open.value = true
  void nextTick(() => panel.value?.focus())
}
function close(): void {
  if (!open.value) return
  open.value = false
  button.value?.focus()
}
const hide = (): void => void (open.value = false)
watch(() => route.fullPath, hide)
watch(panelAsked, show)
window.addEventListener('resize', hide)
onUnmounted(() => window.removeEventListener('resize', hide))

function end(): void {
  close()
  // A page that needs the connection has to be left.
  if (needed.value) xmppSignOut()
  else disconnect()
}
</script>

<template>
  <div v-if="relevant" class="flex-shrink-0">
    <button ref="button" type="button" class="header-button" :class="look.tone" :aria-label="label" :title="label" :aria-expanded="open" data-testid="connection" @click="open ? close() : show()">
      <i v-if="look.icon" class="bi" :class="look.icon" aria-hidden="true"></i>
      <span v-else class="spinner-border spinner-border-sm" aria-hidden="true"></span>
    </button>
    <Teleport to="body">
      <template v-if="open">
        <div class="backdrop" data-testid="connection-backdrop" @click="close"></div>
        <div ref="panel" class="panel text-light" role="dialog" aria-label="Connection" tabindex="-1" :style="place" data-testid="connection-panel" @keydown.esc="close">
          <div class="details">
            <template v-if="domain">
              <div class="fw-semibold">{{ name }}</div>
              <div v-if="name !== domain" class="small text-muted">{{ domain }}</div>
              <div class="small text-muted mt-1"><template v-if="login">{{ login }}, </template>{{ jid.split('/')[0] }}</div>
            </template>
            <div class="small" :class="[look.tone, { 'mt-1': domain }]">{{ look.text }}</div>
          </div>
          <button v-if="modules" type="button" class="item" @click="router.push(modules)"><i class="bi bi-grid" aria-hidden="true"></i>Open modules</button>
          <button v-if="editPath" type="button" class="item" @click="router.push(editPath)"><i class="bi bi-gear" aria-hidden="true"></i>Login settings</button>
          <button v-if="status === 'connected' || status === 'connecting'" type="button" class="item" @click="end"><i class="bi bi-wifi-off" aria-hidden="true"></i>Disconnect</button>
          <button v-if="failed" type="button" class="item" @click="askPassword(failed.jid)"><i class="bi bi-key" aria-hidden="true"></i>Enter password</button>
          <button v-for="l in choices" :key="l.jid" type="button" class="item" @click="start(l.jid)">
            <i class="bi bi-wifi" aria-hidden="true"></i>
            <span class="what">Connect to {{ l.name }}<span v-if="l.several || l.label" class="d-block small text-muted">{{ l.label || l.jid }}</span></span>
          </button>
          <button v-if="canAdd" type="button" class="item" @click="addLogin(pageDomain)"><i class="bi bi-plus-lg" aria-hidden="true"></i>Add login</button>
        </div>
      </template>
    </Teleport>
  </div>
</template>

<style scoped src="./headerButton.css"></style>
<style scoped>
.backdrop {
  position: fixed;
  z-index: 1040;
  inset: 0;
}
.panel {
  position: fixed;
  z-index: 1041;
  max-height: 70vh;
  overflow-y: auto;
  background-color: #1a1d21;
  border: 1px solid #495057;
  border-radius: 0.5rem;
  outline: 0;
}
.details {
  padding: 12px 16px;
  overflow-wrap: anywhere;
}
.item {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  min-height: 48px;
  padding: 6px 16px;
  border: 0;
  border-top: 1px solid #2d3035;
  background: none;
  color: #e9ecef;
  text-align: left;
}
.what {
  min-width: 0;
  overflow-wrap: anywhere;
}
.item > i {
  color: #8b929a;
}
</style>

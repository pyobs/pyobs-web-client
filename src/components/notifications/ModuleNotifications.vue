<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useCredentialStore } from '@/composables/useCredentialStore'
import { usePushNotifications } from '@/composables/usePushNotifications'
import { domainOf, useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { useXmpp } from '@/composables/useXmpp'

// Which errors the modules of a site send notifications about, per XMPP login. The PushNotifier of the site keeps the choice, so it can only
// be changed while connected. Until then there is the one this device read last, and the way to connect, without leaving the page.
// With `off`, the site is switched off in this app: only the logins whose errors still come, since the PushNotifier can't be told yet.
// Nothing comes for a login that has no kind selected, so there is nothing to say about it then.
const props = defineProps<{ domain: string; off?: boolean }>()
const router = useRouter()
const { status, jid, errorMessage, connect, disconnect } = useXmpp()
const { loginsOf, findSite } = useSiteList()
const { getSite, ensureSite } = useSites()
const { getPassword } = useCredentialStore()
const { notificationTypes, preferences, setTypeEnabled, savedPreferences, moduleSends } = usePushNotifications()

// The kinds of pyobs-core's PushNotificationType. One that is new there is shown by its own name.
const LABELS: Record<string, string> = { module_error: 'A module has an error', log_error: 'Errors in the log', log_critical: 'Critical errors in the log' }

const bare = (full: string): string => full.split('/')[0]!
const connected = computed(() => (status.value === 'connected' ? bare(jid.value) : ''))
const elsewhere = computed(() => connected.value !== '' && domainOf(connected.value) !== props.domain)

// The modules are found one after the other after connecting, so for a while it only looks as if this one were missing.
const SEARCH_MS = 10_000
const searching = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
watch(
  connected,
  (now) => {
    clearTimeout(timer)
    searching.value = now !== ''
    if (now) timer = setTimeout(() => (searching.value = false), SEARCH_MS)
  },
  { immediate: true },
)
onUnmounted(() => clearTimeout(timer))

const selected = (login: string): boolean => (savedPreferences.value[login] ?? []).length > 0
const logins = computed(() => {
  const known = [...loginsOf(props.domain).map((l) => bare(l.jid)), ...Object.keys(savedPreferences.value), connected.value]
  return [...new Set(known)]
    .filter((login) => login && domainOf(login) === props.domain && (!props.off || (selected(login) && moduleSends(login))))
    // The list of logins has the last one used first: here nothing may change places when connecting.
    .sort()
    .map((login) => {
      const here = login === connected.value
      const live = here && notificationTypes.value.length > 0
      const saved = savedPreferences.value[login]
      const types = live ? notificationTypes.value : saved ? [...new Set([...Object.keys(LABELS), ...saved])] : []
      return { jid: login, silent: selected(login) && !moduleSends(login), label: loginsOf(props.domain).find((l) => bare(l.jid) === login)?.label, here, live, types, chosen: live ? preferences.value : (saved ?? []) }
    })
})

const connecting = ref('')
const failed = ref<{ jid: string; message: string } | null>(null)

// The login screen, for a password that isn't saved or isn't right. It comes back here.
function askPassword(login: string): void {
  disconnect()
  void router.push({ name: 'login', query: { connect: login, for: 'notifications' } })
}

async function connectHere(login: string): Promise<void> {
  if (connecting.value) return
  connecting.value = login
  failed.value = null
  try {
    const password = await getPassword(login)
    if (!password) return askPassword(login)
    disconnect()
    // The site file may name the address of the server.
    await ensureSite(props.domain)
    await connect(login, password)
  } catch {
    failed.value = { jid: login, message: errorMessage.value || 'Could not connect.' }
  } finally {
    connecting.value = ''
  }
}
const nameOf = (domain: string): string => findSite(domain)?.label || getSite(domain).site?.name || domain
const checked = (event: Event) => (event.target as HTMLInputElement).checked
</script>

<template>
  <div v-if="logins.length > 0" data-testid="notifications-modules">
    <h3 class="part">Errors of the modules</h3>
    <div v-for="(login, i) in logins" :key="login.jid" :class="{ 'mt-3': i }" :data-testid="`module-login-${login.jid}`">
      <p v-if="logins.length > 1" class="small mb-0 text-break"><template v-if="login.label">{{ login.label }}, </template>{{ login.jid }}</p>
      <label v-for="type in off ? [] : login.types" :key="type" class="form-check form-switch row-switch" :class="{ 'text-muted': !login.live }">
        <span class="flex-grow-1">{{ LABELS[type] ?? type }}</span>
        <input class="form-check-input" type="checkbox" role="switch" :disabled="!login.live" :checked="login.chosen.includes(type)" @change="setTypeEnabled(type, checked($event))" />
      </label>

      <p v-if="connecting === login.jid || (login.here && !login.live && searching)" class="small text-muted mb-0" role="status">
        <span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>{{ login.here ? 'Reading…' : 'Connecting…' }}
      </p>
      <p v-else-if="login.here && !login.live" class="small text-muted mb-0">The module that sends them is not there at the moment.</p>
      <template v-else-if="!login.here">
        <p v-if="failed?.jid === login.jid" class="small text-danger mb-2" role="alert">{{ failed.message }}</p>
        <p v-if="off" class="small text-warning mb-2">They still come to this app. Connect once to stop them.</p>
        <p v-else-if="login.silent" class="small text-warning mb-2">They don't come to this app at the moment. Connect once to get them again.</p>
        <p v-if="failed?.jid !== login.jid && (!off || elsewhere)" class="small text-muted mb-2">
          <template v-if="elsewhere">Connected to {{ nameOf(domainOf(connected)) }}. The app can only be connected to one site.</template>
          <template v-else>{{ login.types.length || off ? 'Connect to change these.' : 'Connect once to see and change them.' }}</template>
        </p>
        <div class="d-flex flex-wrap gap-2">
          <button type="button" class="btn btn-outline-primary btn-sm target" :disabled="connecting !== ''" @click="connectHere(login.jid)">
            {{ connected ? 'Disconnect and connect here' : 'Connect' }}
          </button>
          <button v-if="failed?.jid === login.jid" type="button" class="btn btn-outline-secondary btn-sm target" @click="askPassword(login.jid)">Enter password</button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped src="./switches.css"></style>
<style scoped>
.target {
  min-height: 44px;
}
</style>

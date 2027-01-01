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
const { loginsOf } = useSiteList()
const { ensureSite } = useSites()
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
function tapText(login: { types: string[]; silent: boolean }): string {
  if (props.off) return 'Tap to stop them'
  if (login.silent) return 'Tap to get them again'
  return login.types.length ? 'Tap to change' : 'Tap to see and change them'
}
const checked = (event: Event) => (event.target as HTMLInputElement).checked
</script>

<template>
  <div v-if="logins.length > 0" data-testid="notifications-modules">
    <h3 class="part">Errors of the modules</h3>
    <div v-for="(login, i) in logins" :key="login.jid" class="position-relative" :class="{ 'mt-3': i }" :data-testid="`module-login-${login.jid}`">
      <p v-if="logins.length > 1" class="small mb-0 text-break"><template v-if="login.label">{{ login.label }}, </template>{{ login.jid }}</p>
      <label v-for="type in off ? [] : login.types" :key="type" class="form-check form-switch row-switch" :class="{ 'text-muted': !login.live }">
        <span class="flex-grow-1">{{ LABELS[type] ?? type }}</span>
        <input class="form-check-input" type="checkbox" role="switch" :disabled="!login.live" :checked="login.chosen.includes(type)" @change="setTypeEnabled(type, checked($event))" />
      </label>

      <template v-if="!login.here && connecting !== login.jid">
        <p v-if="failed?.jid === login.jid" class="small text-danger mb-0" role="alert">{{ failed.message }}</p>
        <p v-if="off" class="small text-warning mb-0">They still come to this app.</p>
        <p v-else-if="login.silent" class="small text-warning mb-0">They don't come to this app at the moment.</p>
      </template>
      <!-- One line of the same height, connected or not: the sites below must not move when this one is connected or another one takes over. -->
      <p v-if="connecting === login.jid || (login.here && !login.live && searching)" class="line small text-muted" role="status">
        <span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>{{ login.here ? 'Reading…' : 'Connecting…' }}
      </p>
      <p v-else-if="login.here" class="line small text-muted">{{ login.live ? 'Connected' : 'The module that sends them is not there at the moment.' }}</p>
      <!-- Its tap area is all of this login, with the switches that can't be used yet (`stretched-link`). It only connects: what they show may be old. -->
      <button v-else type="button" class="line small stretched-link" :disabled="connecting !== ''" @click="connectHere(login.jid)">
        {{ tapText(login) }}{{ elsewhere ? ', disconnects the other site' : connected ? ', disconnects the other login' : '' }}
      </button>
      <button v-if="failed?.jid === login.jid && !login.here && connecting !== login.jid" type="button" class="btn btn-outline-secondary btn-sm password" @click="askPassword(login.jid)">Enter password</button>
    </div>
  </div>
</template>

<style scoped src="./switches.css"></style>
<style scoped>
.line {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 44px;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  text-align: left;
}
button.line {
  color: #6ea8fe;
}
button.line:disabled {
  opacity: 0.5;
}
button.line:focus-visible {
  outline: 2px solid #6ea8fe;
}
/* Above the tap area. */
.password {
  position: relative;
  z-index: 2;
  min-height: 44px;
}
</style>

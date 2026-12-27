<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { domainOf, useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { useXmpp } from '@/composables/useXmpp'

// The way to connect to a site's modules (XMPP). The app holds one connection at a time, so it may be to another site.
const props = defineProps<{ domain: string; text: string }>()
const router = useRouter()
const { status, jid, errorMessage, disconnect } = useXmpp()
const { loginsOf, findSite } = useSiteList()
const { getSite } = useSites()

const nameOf = (d: string): string => findSite(d)?.label || getSite(d).site?.name || d
const logins = computed(() => loginsOf(props.domain))
const connectedTo = computed(() => (status.value === 'connected' ? domainOf(jid.value) : ''))
const elsewhere = computed(() => connectedTo.value !== '' && connectedTo.value !== props.domain)
const failed = computed(() => (status.value === 'error' && domainOf(jid.value) === props.domain ? errorMessage.value : ''))

// The login screen takes the saved password or asks for it. It only opens without a connection; disconnecting also clears
// a failed attempt, so that the saved password is tried again.
function connect(login: string): void {
  disconnect()
  void router.push({ name: 'login', query: { connect: login } })
}
function addLogin(): void {
  disconnect()
  void router.push({ name: 'login', query: { site: props.domain } })
}
</script>

<template>
  <div class="pyobs-card mb-3" data-testid="modules-card">
    <p v-if="status === 'connecting'" class="mb-0 text-muted" role="status">
      <span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Connecting…
    </p>
    <template v-else>
      <p v-if="elsewhere" class="small">Connected to {{ nameOf(connectedTo) }}. The app can only be connected to one site.</p>
      <p v-else class="small text-muted">{{ text }}</p>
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
</template>

<style scoped>
.target {
  min-height: 44px;
}
.login {
  overflow-wrap: anywhere;
}
</style>

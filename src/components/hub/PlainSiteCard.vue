<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import SiteLogo from '@/components/hub/SiteLogo.vue'
import { openConnectionPanel, useConnectionInfo } from '@/composables/useConnectionInfo'
import { useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { useXmpp } from '@/composables/useXmpp'

// A site on the hub without services this app can show: there is only its XMPP login, if it has one, and the old layout (AppLayout.vue).
const props = defineProps<{ domain: string }>()
const router = useRouter()
const { disconnect } = useXmpp()
const { status, domain: connected, name: connectedName, nameOf } = useConnectionInfo()
const name = computed(() => nameOf(props.domain))
// The one used last
const login = computed(() => useSiteList().loginsOf(props.domain)[0])

const busy = computed(() => status.value === 'connected' || status.value === 'connecting')
const line = computed(() => {
  if (!login.value) return 'Nothing to show in this app without an XMPP login. Tap to add one'
  if (!busy.value) return 'Tap to connect (XMPP)'
  if (connected.value !== props.domain) return `Connected to ${connectedName.value}. Tap to disconnect first`
  return status.value === 'connected' ? 'Connected. Tap to open' : 'Connecting…'
})
function open(): void {
  if (!login.value) void router.push(`/edit-site/${encodeURIComponent(props.domain)}`)
  else if (!busy.value) {
    // Clears a failed attempt, or the login screen would take it for one of this login.
    disconnect()
    void router.push({ name: 'login', query: { connect: login.value.jid } })
  } else if (connected.value !== props.domain) openConnectionPanel()
  else if (status.value === 'connected') void router.push('/')
}
</script>

<template>
  <button type="button" class="pyobs-card w-100 h-100 d-flex flex-column gap-2 text-start text-light" :data-testid="`plain-card-${domain}`" @click="open">
    <span class="d-flex align-items-center gap-2 w-100" style="padding-right: 36px">
      <SiteLogo :domain="domain" :name="name" :logo="useSites().getSite(domain).site?.logo" />
      <span class="title flex-grow-1">
        <span class="h6 mb-0 d-block text-truncate">{{ name }}</span>
        <span v-if="name !== domain" class="d-block small text-muted text-truncate">{{ domain }}</span>
      </span>
    </span>
    <span class="small text-muted">{{ line }}</span>
  </button>
</template>

<style scoped>
.title {
  min-width: 0;
}
</style>

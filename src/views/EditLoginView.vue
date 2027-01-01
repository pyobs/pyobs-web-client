<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageHeader from '@/components/PageHeader.vue'
import { domainOf, useSiteList } from '@/composables/useSiteList'
import { useXmpp } from '@/composables/useXmpp'
import { bareJid } from '@/composables/useSiteConnect'
import { goBackBy } from '@/utils/historyPaths'
import EditConnectionView from '@/views/EditConnectionView.vue'

// The settings of an XMPP login as a page of its own, from the connection indicator: unlike the login screen it opens while connected.
const route = useRoute()
const router = useRouter()
const { jid: connectedJid, disconnect } = useXmpp()
const { findLogin } = useSiteList()
const jid = String(route.params.jid)
const known = computed(() => findLogin(jid) !== undefined)

async function back(): Promise<void> {
  // Removed: its connection goes too, or it would be made again with a password nobody can see any more.
  if (!findLogin(jid) && bareJid(connectedJid.value) === bareJid(jid)) disconnect()
  if (typeof window.history.state?.back === 'string') await goBackBy(router, 1)
  else await router.replace('/')
}
</script>

<template>
  <div class="screen text-light">
    <div class="mx-auto" style="max-width: 480px">
      <PageHeader class="mb-3" title="Login settings" :site="domainOf(jid)" @back="back" />
      <EditConnectionView v-if="known" :jid="jid" no-connect @back="back" />
      <p v-else class="text-muted small">This login is not saved in this app.</p>
    </div>
  </div>
</template>

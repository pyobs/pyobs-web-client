<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AddSiteSheet from '@/components/AddSiteSheet.vue'
import PageHeader from '@/components/PageHeader.vue'
import { useCredentialStore } from '@/composables/useCredentialStore'
import { bareJid } from '@/composables/useSiteConnect'
import { domainOf, useSiteList } from '@/composables/useSiteList'
import { useXmpp } from '@/composables/useXmpp'
import { goUp } from '@/utils/navigateBack'
import EditSiteView from '@/views/EditSiteView.vue'

// A saved site, from its card on the hub: its label, its XMPP logins and removing it.
const route = useRoute()
const router = useRouter()
const domain = String(route.params.domain).toLowerCase()
const { findSite, loginsOf } = useSiteList()
const { jid: connectedJid, disconnect } = useXmpp()
const { getPassword } = useCredentialStore()
const known = computed(() => findSite(domain) !== undefined)
const logins = computed(() => loginsOf(domain))

const saved = ref(new Set<string>())
async function readPasswords(): Promise<void> {
  const has = await Promise.all(logins.value.map(async ({ jid }) => ((await getPassword(bareJid(jid))) !== null ? [jid] : [])))
  saved.value = new Set(has.flat())
}
watch(logins, readPasswords, { immediate: true })

const adding = ref(false)
function added(): void {
  adding.value = false
  void readPasswords()
}

function back(): void {
  // Removed: its connection goes too.
  if (!findSite(domain) && domainOf(connectedJid.value) === domain) disconnect()
  void goUp(router, '/hub')
}
</script>

<template>
  <div class="screen text-light">
    <div class="mx-auto" style="max-width: 480px">
      <PageHeader class="mb-3" title="Site settings" @back="back" />
      <EditSiteView v-if="known" :domain="domain" @back="back">
        <div class="mb-4" data-testid="site-logins">
          <div class="text-muted mb-2" style="font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.06em">XMPP logins</div>
          <div class="rounded-3 overflow-hidden" style="background-color: #1a1d21; border: 1px solid #2d3035">
            <RouterLink v-for="login in logins" :key="login.jid" :to="`/edit-login/${encodeURIComponent(login.jid)}`" class="row-link text-light">
              <i class="bi bi-person-badge text-muted" aria-hidden="true"></i>
              <span class="what">
                <span class="d-block text-truncate">{{ login.label || login.jid }}</span>
                <span v-if="login.label" class="d-block small text-muted text-truncate">{{ login.jid }}</span>
                <span class="d-block small" :class="saved.has(login.jid) ? 'text-info' : 'text-muted'">{{ saved.has(login.jid) ? 'Password saved' : 'No saved password' }}</span>
              </span>
              <i class="bi bi-chevron-right text-secondary" aria-hidden="true"></i>
            </RouterLink>
            <button type="button" class="row-link text-muted" @click="adding = true"><i class="bi bi-plus-lg" aria-hidden="true"></i>Add XMPP login</button>
          </div>
        </div>
      </EditSiteView>
      <p v-else class="text-muted small">This site is not saved in this app.</p>
    </div>
    <AddSiteSheet v-if="adding" :site="domain" @close="adding = false" @added="added" />
  </div>
</template>

<style scoped>
.row-link {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 48px;
  padding: 8px 16px;
  border: 0;
  background: none;
  text-align: left;
  text-decoration: none;
}
.row-link + .row-link {
  border-top: 1px solid #2d3035;
}
.what {
  flex: 1;
  min-width: 0;
}
</style>

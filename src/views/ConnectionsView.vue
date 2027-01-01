<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Strophe } from 'strophe.js'
import { useBreakpoint } from '@/composables/useBreakpoint'
import { useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { useCredentialStore } from '@/composables/useCredentialStore'
import { useRouter } from 'vue-router'
import { useAdminEntry } from '@/features/admin/useAdminSite'
import AccountSection from '@/components/AccountSection.vue'
import AddSiteSheet from '@/components/AddSiteSheet.vue'

// "Sites", the offline-usable app start screen: the saved sites (addable without ever connecting),
// each with its XMPP logins underneath (a site needs none), each login showing whether a password is
// remembered. Editing a login's server/VFS settings is EditConnectionView.vue, a site's label and
// removal EditSiteView.vue; this screen lists and adds
// (specs/design/xmpp-login-and-sites.md). For the web version and for those who only use XMPP: with a pyobs account the app starts on
// HubView.vue instead.

const emit = defineEmits<{ connect: [jid: string]; edit: [jid: string]; 'edit-site': [domain: string] }>()

const { layout } = useBreakpoint()
const { sites, logins, loginsOf } = useSiteList()
const { getPassword } = useCredentialStore()
const { getSite } = useSites()

const appVersion = __APP_VERSION__

function bareJidOf(jid: string): string {
  return Strophe.getBareJidFromJid(jid) ?? jid
}

const jidsWithSavedPassword = ref<Set<string>>(new Set())

async function refreshPasswordFlags() {
  const flags = await Promise.all(
    logins.value.map(async ({ jid }) => [jid, (await getPassword(bareJidOf(jid))) !== null] as const),
  )
  jidsWithSavedPassword.value = new Set(flags.filter(([, has]) => has).map(([j]) => j))
}

watch(logins, refreshPasswordFlags, { immediate: true })

// Admin works without XMPP, so a site with admin screens gets a button for them.
const router = useRouter()
const { visible: adminVisible, check: checkAdmin } = useAdminEntry()
watch(sites, (list) => list.forEach((s) => void checkAdmin(s.domain)), { immediate: true })
function openAdmin(domain: string) {
  void router.push(`/admin/${encodeURIComponent(domain)}`)
}

function siteName(domain: string, label?: string): string {
  return label || getSite(domain).site?.name || domain
}

// The sheet to add a site, or a login to `addTo`.
const adding = ref(false)
const addTo = ref('')
function openAddSheet(site = '') {
  addTo.value = site
  adding.value = true
}
function onAdded() {
  adding.value = false
  void refreshPasswordFlags()
}
</script>

<template>
  <div style="position:relative">
    <div class="d-flex flex-column align-items-center gap-2 mb-4">
      <img src="/pyobs-logo-dark.gif" alt="pyobs" style="height:30px" />
      <div class="text-muted text-center" style="font-size:0.8rem">
        Sites work offline — add, edit, or remove them without a live server.
      </div>
    </div>

    <div class="text-muted mb-2" style="font-size:0.7rem; text-transform:uppercase; letter-spacing:.06em">
      Sites
    </div>

    <p v-if="sites.length === 0" class="text-muted" style="font-size:0.85rem">
      <i class="bi bi-info-circle me-1"></i>
      No sites yet.
    </p>

    <div
      v-for="site in sites"
      :key="site.domain"
      class="rounded-3 mb-2"
      style="background-color:#1a1d21; border:1px solid #2d3035"
      :data-testid="`site-${site.domain}`"
    >
      <div class="d-flex align-items-center gap-2" style="min-height:56px; padding:10px 8px 10px 16px">
        <div class="flex-grow-1 text-break" style="min-width:0">
          <div class="text-light fw-semibold text-truncate" style="font-size:0.98rem">{{ siteName(site.domain, site.label) }}</div>
          <div class="text-muted text-truncate" style="font-size:0.78rem">{{ site.domain }}</div>
        </div>
        <button
          v-if="adminVisible(site.domain)"
          type="button"
          class="btn p-0 d-flex align-items-center justify-content-center flex-shrink-0"
          style="width:44px; height:44px; color:#8b929a"
          title="Admin"
          @click.stop="openAdmin(site.domain)"
        >
          <i class="bi bi-hdd-network"></i>
        </button>
        <button
          type="button"
          class="btn p-0 d-flex align-items-center justify-content-center flex-shrink-0"
          style="width:44px; height:44px; color:#8b929a"
          title="Site settings"
          @click.stop="emit('edit-site', site.domain)"
        >
          <i class="bi bi-gear"></i>
        </button>
      </div>

      <div
        v-for="login in loginsOf(site.domain)"
        :key="login.jid"
        class="d-flex align-items-center gap-2"
        style="min-height:64px; padding:10px 8px 10px 16px; cursor:pointer; border-top:1px solid #2d3035"
        @click="emit('connect', login.jid)"
      >
        <i class="bi bi-person-badge text-muted flex-shrink-0"></i>
        <div class="flex-grow-1 text-break" style="min-width:0">
          <div class="text-light text-truncate" style="font-size:0.92rem">{{ login.label || login.jid }}</div>
          <div v-if="login.label" class="text-muted text-truncate" style="font-size:0.78rem">{{ login.jid }}</div>
          <div class="d-flex align-items-center gap-1" style="font-size:0.78rem" :class="jidsWithSavedPassword.has(login.jid) ? 'text-info' : 'text-muted'">
            <i v-if="jidsWithSavedPassword.has(login.jid)" class="bi bi-lock-fill"></i>
            {{ jidsWithSavedPassword.has(login.jid) ? 'Password saved' : 'No saved password' }}
          </div>
        </div>
        <button
          type="button"
          class="btn p-0 d-flex align-items-center justify-content-center flex-shrink-0"
          style="width:44px; height:44px; color:#8b929a"
          title="Login settings"
          @click.stop="emit('edit', login.jid)"
        >
          <i class="bi bi-gear"></i>
        </button>
      </div>

      <!-- Only a site without a login offers one; the data holds several, the screen creates one. -->
      <button
        v-if="loginsOf(site.domain).length === 0"
        type="button"
        class="btn btn-link btn-sm text-muted w-100 text-start"
        style="min-height:44px; padding-left:16px; font-size:0.8rem; border-top:1px solid #2d3035; border-radius:0"
        @click="openAddSheet(site.domain)"
      >
        <i class="bi bi-plus-lg me-1"></i>Add XMPP login
      </button>
    </div>

    <p class="text-muted mt-2" style="font-size:0.75rem">
      Tap an XMPP login to sign in. The gear opens the settings of a login (server, VFS endpoints) or a site (label), where they can also be removed.
    </p>

    <!-- Kept as a fallback next to the list itself (not just the FAB) since
         a plain link is easier to find without touch-target guessing. In wide
         windows it is the only one: the corner is too far from the list. -->
    <button
      type="button"
      :class="layout === 'phone' ? 'btn btn-link btn-sm text-muted p-0' : 'btn btn-outline-primary'"
      :style="layout === 'phone' ? 'font-size:0.8rem' : 'min-height:44px'"
      @click="openAddSheet()"
    >
      <i class="bi bi-plus-lg me-1"></i>Add a site
    </button>

    <!-- The pyobs account, here too: sign-in doesn't need XMPP, so it has to work from the start
         screen (admin works when ejabberd is down). -->
    <AccountSection class="mt-4 mb-5" />

    <button
      v-if="layout === 'phone'"
      type="button"
      class="d-flex align-items-center justify-content-center"
      style="position:fixed; right:20px; bottom:max(28px, env(safe-area-inset-bottom)); width:56px; height:56px; border-radius:28px; background:#0d6efd; color:#fff; border:none; box-shadow:0 6px 16px rgba(0,0,0,0.35)"
      aria-label="Add a site"
      @click="openAddSheet()"
    >
      <i class="bi bi-plus-lg" style="font-size:1.4rem"></i>
    </button>

    <AddSiteSheet v-if="adding" :site="addTo" @close="adding = false" @added="onAdded" />

    <div class="text-center text-muted mt-4" style="font-size:0.68rem">v{{ appVersion }}</div>
  </div>
</template>

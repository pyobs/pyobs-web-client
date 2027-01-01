<script setup lang="ts">
import { computed, ref } from 'vue'
import { Capacitor } from '@capacitor/core'
import { Strophe } from 'strophe.js'
import LoginNameInput from '@/components/LoginNameInput.vue'
import { useCredentialStore } from '@/composables/useCredentialStore'
import { fullJid, useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'

// Adds a site or an XMPP login, without connecting. `site`: a login for that one.
const props = withDefaults(defineProps<{ site?: string }>(), { site: '' })
const emit = defineEmits<{ close: []; added: [] }>()
const { addSite, addLogin } = useSiteList()
const { setPassword } = useCredentialStore()
const { getSite, refreshSite, ensureSite } = useSites()
// No Keychain/Keystore on the web build — see useCredentialStore.ts and issue #53.
const canRememberPassword = Capacitor.isNativePlatform()

function bareJidOf(jid: string): string {
  return Strophe.getBareJidFromJid(jid) ?? jid
}

// A domain adds a site, a JID adds the login and its site. With a `site` the username is enough.
const typed = ref('')
const newEntry = computed(() => fullJid(typed.value, props.site))
const newLabel = ref('')
const newPassword = ref('')

const isJid = computed(() => props.site !== '' || newEntry.value.includes('@'))
function domainOfEntry(entry: string): string {
  const e = entry.trim()
  return (e.includes('@') ? (Strophe.getDomainFromJid(e) ?? '') : e).toLowerCase()
}
const newSiteFile = computed(() => getSite(domainOfEntry(newEntry.value)).site)

// On leaving the field, not on every keystroke.
function loadNewSite() {
  void refreshSite(domainOfEntry(newEntry.value))
}

async function confirmAdd() {
  const entry = newEntry.value
  const domain = domainOfEntry(entry)
  if (!entry || !domain) return
  await ensureSite(domain)
  if (entry.includes('@')) {
    addLogin(entry, newLabel.value.trim() || undefined)
    if (newPassword.value) {
      await setPassword(bareJidOf(entry), newPassword.value)
    }
  } else {
    addSite(domain, newLabel.value.trim() || undefined)
  }
  emit('added')
}
</script>

<template>
  <div
    style="position:fixed; inset:0; background:rgba(0,0,0,0.55); display:flex; align-items:flex-end; z-index:20"
    @click.self="emit('close')"
  >
    <div class="w-100 p-4" style="background:#1a1d21; padding-bottom:calc(1.5rem + env(safe-area-inset-bottom)); border:1px solid #2d3035; border-top-left-radius:20px; border-top-right-radius:20px">
      <div class="mx-auto mb-3" style="width:36px; height:4px; border-radius:2px; background:#495057"></div>
      <div class="text-light fw-semibold text-center mb-3" style="font-size:1.05rem">{{ isJid ? 'New XMPP login' : 'New site' }}</div>
      <label class="form-label text-muted" for="newEntry" style="font-size:0.78rem">{{ site ? 'Username, or full JID' : 'Domain or XMPP JID' }}</label>
      <div class="mb-2">
        <LoginNameInput id="newEntry" v-model="typed" :site="site" :placeholder="site ? 'username' : 'monet.example.com or user@monet.example.com'" @change="loadNewSite" />
      </div>
      <p v-if="newSiteFile" class="text-info mb-2" style="font-size:0.72rem">
        <i class="bi bi-check-circle me-1"></i>
        Found {{ newSiteFile.name || 'site information' }}
        <span v-if="newSiteFile.services.length">({{ newSiteFile.services.map((s) => s.type).join(', ') }})</span>
      </p>
      <p v-else-if="newEntry" class="text-muted mb-2" style="font-size:0.72rem">
        No site information yet. A site without it still works for XMPP.
      </p>
      <label class="form-label text-muted" style="font-size:0.78rem">Label <span class="text-secondary">(optional)</span></label>
      <input
        v-model="newLabel"
        type="text"
        class="form-control bg-dark border-secondary text-light mb-2"
        :placeholder="isJid ? 'e.g. Operator' : newSiteFile?.name || 'e.g. My Telescope'"
      />
      <template v-if="isJid && canRememberPassword">
        <label class="form-label text-muted" style="font-size:0.78rem">Password <span class="text-secondary">(optional)</span></label>
        <input
          v-model="newPassword"
          type="password"
          class="form-control bg-dark border-secondary text-light mb-2"
          placeholder="Leave blank to enter it later"
          autocomplete="off"
          @keydown.enter.prevent="confirmAdd"
        />
        <p class="text-muted mb-3" style="font-size:0.72rem">
          Server and VFS settings can be added after, in the settings of the login. A saved password lets Connect skip straight in next time.
        </p>
      </template>
      <p v-else-if="isJid" class="text-muted mb-3" style="font-size:0.72rem">
        <i class="bi bi-info-circle me-1"></i>
        Server and VFS settings can be added after, in the settings of the login. Remembering passwords needs the native app.
      </p>
      <button type="button" class="btn btn-primary w-100 mb-2" :disabled="!newEntry" @click="confirmAdd">Add</button>
      <button type="button" class="btn btn-link w-100 text-muted" @click="emit('close')">Cancel</button>
    </div>
  </div>
</template>

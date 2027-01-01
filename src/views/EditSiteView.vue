<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { useConfirmArm } from '@/composables/useConfirmArm'
import { useLoginServer } from '@/composables/useLoginServer'
import { loginHost } from '@/utils/loginServer'
import { forgetLoginData } from '@/composables/useLoginCleanup'
import { removeLogSelection } from '@/features/admin/logSelection'
import { dropSiteCard } from '@/features/hub/useHub'
import { removeWeatherPeriod } from '@/features/weather/weather'
import { removeWebcamChoice } from '@/features/webcams/webcams'

// A saved site: its label, what its site file says (read-only) and removing it, with the XMPP logins
// that belong to it (specs/design/xmpp-login-and-sites.md).
const props = defineProps<{ domain: string }>()
const emit = defineEmits<{ back: [] }>()

const { findSite, loginsOf, setSiteLabel, removeSite } = useSiteList()
const { getSite, refreshSite } = useSites()
const site = computed(() => getSite(props.domain).site)
watch(() => props.domain, (d) => void refreshSite(d), { immediate: true })

const logins = computed(() => loginsOf(props.domain))

const { chosen } = useLoginServer()
const otherServer = computed(() => chosen.value !== null && site.value?.keycloak !== undefined && site.value.keycloak.issuer !== chosen.value.issuer)

// Local until Save commits it; Cancel discards it.
const labelInput = ref('')
watch(
  () => props.domain,
  (d) => (labelInput.value = findSite(d)?.label ?? ''),
  { immediate: true },
)
function save() {
  setSiteLabel(props.domain, labelInput.value.trim() || undefined)
  emit('back')
}

const confirmArm = useConfirmArm()

function remove() {
  const gone = logins.value.map((l) => l.jid)
  removeSite(props.domain)
  dropSiteCard(props.domain)
  removeLogSelection(props.domain)
  removeWebcamChoice(props.domain)
  removeWeatherPeriod(props.domain)
  for (const jid of gone) void forgetLoginData(jid)
  emit('back')
}
</script>

<template>
  <div>
    <div class="mb-4">
      <div class="text-light fw-semibold text-truncate" style="font-size:1rem">{{ labelInput || site?.name || domain }}</div>
      <div class="text-muted text-truncate" style="font-size:0.78rem">{{ domain }}</div>
    </div>

    <div class="mb-4">
      <div class="text-muted mb-2" style="font-size:0.7rem; text-transform:uppercase; letter-spacing:.06em">Label</div>
      <div class="rounded-3 p-3" style="background-color:#1a1d21; border:1px solid #2d3035">
        <input
          v-model="labelInput"
          type="text"
          class="form-control form-control-sm bg-dark border-secondary text-light mb-2"
          :placeholder="site?.name || 'e.g. My Telescope'"
        />
        <div class="text-muted" style="font-size:0.75rem">Shown instead of the site name in the app and the widgets.</div>
      </div>
    </div>

    <div class="mb-4">
      <div class="text-muted mb-2" style="font-size:0.7rem; text-transform:uppercase; letter-spacing:.06em">Services</div>
      <div class="rounded-3 p-3" style="background-color:#1a1d21; border:1px solid #2d3035">
        <div v-if="!site" class="text-muted" style="font-size:0.8rem">No site information for this domain.</div>
        <div v-else-if="!site.services.length" class="text-muted" style="font-size:0.8rem">None.</div>
        <div v-for="service in site?.services" :key="service.url" class="mb-2">
          <div v-if="service.root" class="text-light" style="font-size:0.9rem">Files of the modules ({{ service.root }})</div>
          <div v-else class="text-light text-capitalize" style="font-size:0.9rem">{{ service.type }}</div>
          <div class="text-muted text-break" style="font-size:0.75rem">{{ service.url }}</div>
        </div>
        <div v-if="site?.keycloak" class="mt-2">
          <div class="text-light" style="font-size:0.9rem">Login server</div>
          <div class="text-muted text-break" style="font-size:0.75rem">{{ loginHost(site.keycloak.issuer) }}</div>
          <div v-if="otherServer" class="text-warning" style="font-size:0.75rem">
            Not the one you sign in at, so this site works over XMPP only.
          </div>
        </div>
        <div v-if="logins.length && !$slots.default" class="mt-2">
          <div class="text-light" style="font-size:0.9rem">XMPP</div>
          <div v-for="login in logins" :key="login.jid" class="text-muted text-break" style="font-size:0.75rem">
            Telescope control as {{ login.jid }}
          </div>
        </div>
      </div>
    </div>

    <!-- Its logins, where they can be edited from here -->
    <slot></slot>

    <div class="d-flex gap-2 mb-2">
      <button type="button" class="btn btn-outline-secondary flex-fill" @click="save">Save</button>
    </div>
    <button type="button" class="btn btn-link w-100 text-muted mb-4" @click="emit('back')">Cancel</button>

    <button
      type="button"
      class="btn w-100 d-flex align-items-center justify-content-center gap-2"
      data-testid="remove-site"
      :style="
        confirmArm.isArmed('remove')
          ? 'height:48px; border-radius:12px; border:1px solid #dc3545; background:#dc354520; color:#ff8f8f'
          : 'height:48px; border-radius:12px; border:1px solid #dc354540; color:#ff8f8f'
      "
      @click="confirmArm.confirm('remove') && remove()"
    >
      <i class="bi bi-trash"></i>
      {{ confirmArm.isArmed('remove') ? 'Confirm remove?' : 'Remove site' }}
    </button>
    <p v-if="logins.length" class="text-muted text-center mt-2" style="font-size:0.72rem">
      Also removes its {{ logins.length === 1 ? 'XMPP login' : logins.length + ' XMPP logins' }}
      with saved passwords, VFS endpoints and tokens.
    </p>
  </div>
</template>

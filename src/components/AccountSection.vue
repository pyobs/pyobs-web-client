<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useKeycloak } from '@/composables/useKeycloak'
import { useLoginServer, type LoginCandidate } from '@/composables/useLoginServer'
import { useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import LoginServerConfirm from '@/components/LoginServerConfirm.vue'
import { usePushNotifications } from '@/composables/usePushNotifications'
import { appFeatures } from '@/features/hub/appOnly'
import { usePortalNotifications } from '@/features/notifications/usePortalNotifications'
import { loginHost } from '@/utils/loginServer'

// The pyobs account (Keycloak): who is signed in, sign in and out. Separate from the XMPP login,
// which stays what it was. Used in More (compact), Settings (desktop) and on /account.
//
// The login server comes from the saved sites' files: without one there is nothing to sign in to, and
// the first sign-in asks the user to confirm it.
const props = defineProps<{ returnTo?: string }>()
const { status, username, error, login, logout, changeLoginServer } = useKeycloak()
const { chosen, listsNothing, candidates, accept } = useLoginServer()
const { sites } = useSiteList()
const { ensureSite } = useSites()
const { available } = usePortalNotifications()
const { moduleSites } = usePushNotifications()
const route = useRoute()
// From a portal (needs the login) or from the modules of a site (doesn't). Not on the page itself.
const notifications = computed(
  () => appFeatures() && route.name !== 'notifications' && ((status.value === 'signedIn' && available.value) || moduleSites.value.length > 0),
)

// It can take some seconds: the portals are told first that this device gets no more notifications.
const leaving = ref(false)
async function signOut(): Promise<void> {
  leaving.value = true
  await logout()
  leaving.value = false
}

// A site may never have been looked at in this session, so its site file may be missing.
watch(sites, (list) => list.forEach((s) => void ensureSite(s.domain)), { immediate: true })

const found = computed(candidates)
const host = computed(() => (chosen.value ? loginHost(chosen.value.issuer) : ''))
const canSignIn = computed(() => chosen.value !== null || found.value.length > 0)
const unused = computed(() => chosen.value !== null && !found.value.some((c) => c.issuer === chosen.value?.issuer))

const asking = ref(false)
const busy = ref(false)
const acceptError = ref('')

function signIn(): void {
  if (chosen.value) void login(props.returnTo)
  else {
    acceptError.value = ''
    asking.value = true
  }
}
// The first start goes on to the sign-in as soon as the site is known.
defineExpose({ signIn })

async function confirm(candidate: LoginCandidate): Promise<void> {
  busy.value = true
  acceptError.value = ''
  const problem = await accept(candidate.issuer, candidate.sites[0]?.domain ?? '')
  busy.value = false
  if (problem) acceptError.value = problem
  else if (asking.value) {
    asking.value = false
    await login(props.returnTo)
  }
}
</script>

<template>
  <div class="pyobs-card">
    <div class="d-flex align-items-center gap-2">
      <i class="bi bi-person-circle text-secondary"></i>
      <div class="flex-grow-1" style="min-width: 0">
        <div class="text-light fw-semibold" style="font-size: 0.85rem">pyobs account</div>
        <div class="text-muted text-truncate" style="font-size: 0.75rem">
          <template v-if="status === 'loading'">Checking login…</template>
          <template v-else-if="status === 'signedIn'">Signed in as {{ username }}</template>
          <template v-else-if="canSignIn">Not signed in</template>
          <template v-else>Add a site to sign in</template>
        </div>
      </div>
      <button v-if="status === 'signedOut' && canSignIn" type="button" class="btn btn-primary btn-sm" @click="signIn">
        Sign in
      </button>
      <RouterLink v-else-if="status === 'signedOut' && route.name !== 'login' && route.name !== 'hub'" to="/login" class="btn btn-outline-secondary btn-sm">
        Sites
      </RouterLink>
      <button
        v-else-if="status === 'signedIn'"
        type="button"
        class="btn btn-outline-secondary btn-sm"
        :disabled="leaving"
        @click="signOut"
      >
        <span v-if="leaving" class="spinner-border spinner-border-sm me-1" role="status"></span>Sign out
      </button>
    </div>
    <RouterLink
      v-if="notifications"
      to="/notifications"
      class="d-flex align-items-center gap-2 mt-2 text-light text-decoration-none"
      style="min-height: 44px; font-size: 0.85rem"
      data-testid="account-notifications"
    >
      <i class="bi bi-bell text-secondary"></i><span class="flex-grow-1">Notifications</span><i class="bi bi-chevron-right text-secondary"></i>
    </RouterLink>
    <div v-if="chosen" class="d-flex align-items-center gap-2 mt-2 text-muted" style="font-size: 0.75rem">
      <span class="flex-grow-1 text-break" data-testid="login-server">Login server: {{ host }}</span>
      <button
        v-if="status === 'signedOut'"
        type="button"
        class="btn btn-link btn-sm p-0"
        data-testid="login-server-change"
        @click="changeLoginServer"
      >
        Change
      </button>
    </div>
    <div v-if="listsNothing" class="alert alert-warning py-2 small mt-2 mb-0">The login server doesn't list any sites.</div>
    <div v-else-if="unused" class="text-warning small mt-1">None of your sites uses this login server.</div>
    <div v-if="error" class="alert alert-danger py-2 small mt-2 mb-0">{{ error }}</div>
    <LoginServerConfirm
      v-if="asking && status === 'signedOut'"
      :candidates="found"
      :busy="busy"
      :error="acceptError"
      @confirm="confirm"
      @cancel="asking = false"
    />
  </div>
</template>

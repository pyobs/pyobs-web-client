<script setup lang="ts">
import { useKeycloak } from '@/composables/useKeycloak'

// The pyobs account (Keycloak): who is signed in, sign in and out. Separate from the XMPP login,
// which stays what it was. Used in More (compact), Settings (desktop) and on /account.
const props = defineProps<{ returnTo?: string }>()
const { status, username, error, login, logout } = useKeycloak()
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
          <template v-else>Not signed in</template>
        </div>
      </div>
      <button
        v-if="status === 'signedOut'"
        type="button"
        class="btn btn-primary btn-sm"
        @click="login(props.returnTo)"
      >
        Sign in
      </button>
      <button
        v-else-if="status === 'signedIn'"
        type="button"
        class="btn btn-outline-secondary btn-sm"
        @click="logout"
      >
        Sign out
      </button>
    </div>
    <div v-if="error" class="alert alert-danger py-2 small mt-2 mb-0">{{ error }}</div>
  </div>
</template>

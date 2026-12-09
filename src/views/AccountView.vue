<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AccountSection from '@/components/AccountSection.vue'
import { useKeycloak } from '@/composables/useKeycloak'

// The pyobs account on its own page, for places that need a login and can't ask for it themselves.
// Works without an XMPP connection. `returnTo` is where to go on after signing in.
const route = useRoute()
const router = useRouter()
const { status, takeReturnTo } = useKeycloak()

// Only a path inside the app.
const returnTo = computed(() => {
  const value = route.query.returnTo
  return typeof value === 'string' && /^\/(?![/\\])/.test(value) ? value : undefined
})

watch(
  status,
  (value) => {
    if (value !== 'signedIn') return
    // On a phone the login comes back to the app, not to this page's URL.
    void router.replace(takeReturnTo() ?? returnTo.value ?? '/')
  },
  { immediate: true },
)
</script>

<template>
  <div
    class="vh-100 overflow-auto text-light p-3"
    style="background-color: #111316; padding-top: calc(1rem + env(safe-area-inset-top)) !important"
  >
    <div class="mx-auto" style="max-width: 480px">
      <div class="d-flex align-items-center justify-content-between mb-3">
        <h1 class="h6 mb-0">Account</h1>
        <RouterLink to="/" class="btn btn-outline-secondary btn-sm">Back</RouterLink>
      </div>
      <AccountSection :return-to="returnTo" />
    </div>
  </div>
</template>

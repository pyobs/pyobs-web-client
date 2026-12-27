<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import AccountSection from '@/components/AccountSection.vue'
import ProcessControls from '@/components/admin/ProcessControls.vue'
import ProcessLogs from '@/components/admin/ProcessLogs.vue'
import { useAdmin } from '@/features/admin/useAdmin'
import { goUp } from '@/utils/navigateBack'

// One module of a site's web-admin: status, start/stop/restart, logs. In the app's site pages SiteModuleView.vue has all of it.
const route = useRoute()
const domain = String(route.params.domain)
const host = String(route.params.host)
const name = String(route.params.module)
const admin = useAdmin(domain)

// The server's display name for the host, like the list shows it.
const hostLabel = computed(() => admin.hosts.value.find((h) => h.name === host)?.label ?? host)

const module = computed(() => admin.modules.value[host]?.find((m) => m.name === name))
const back = `/admin/${encodeURIComponent(domain)}`
</script>

<template>
  <div
    class="vh-100 overflow-auto text-light p-3"
    style="background-color: #111316; padding-top: calc(1rem + env(safe-area-inset-top)) !important"
  >
    <div class="mx-auto" style="max-width: 720px">
      <div class="d-flex align-items-center gap-2 mb-3">
        <button type="button" class="btn btn-outline-secondary btn-sm" style="min-height: 36px" @click="goUp($router, back)">Back</button>
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">{{ name }}</h1>
        <span class="text-muted small">{{ hostLabel }}</span>
      </div>

      <div v-if="admin.error.value?.kind === 'signedOut'">
        <p class="text-muted small">Your login has ended. Sign in again to see this module.</p>
        <AccountSection :return-to="route.fullPath" />
      </div>
      <div v-else-if="admin.error.value?.kind === 'forbidden'" class="alert alert-warning small">
        Your account has no admin access here.
      </div>
      <div v-else-if="admin.error.value" class="alert alert-secondary small">Admin is not available right now.</div>

      <template v-else>
        <p v-if="!module && admin.loading.value" class="text-muted small">
          <span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…
        </p>
        <p v-else-if="!module" class="text-muted small">This module is not known on {{ host }}.</p>

        <ProcessControls v-else :admin="admin" :host="host" :module="module" />

        <ProcessLogs :admin="admin" :host="host" :name="name" />
      </template>
    </div>
  </div>
</template>

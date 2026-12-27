<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AccountSection from '@/components/AccountSection.vue'
import { useSites } from '@/composables/useSites'
import { useAdmin } from '@/features/admin/useAdmin'
import { hasAdminFeature } from '@/features/admin/useAdminSite'
import { formatAge, statusColor } from '@/features/admin/format'
import { leave } from '@/utils/navigateBack'
import { hasOverview, logsPath, siteHome } from '@/features/hub/siteNav'

// The modules of a site's web-admin, all its hosts. Needs a Keycloak login, not XMPP.
const route = useRoute()
const router = useRouter()
const domain = computed(() => String(route.params.domain))
const admin = useAdmin(domain.value)
const { getSite } = useSites()

const siteName = computed(() => getSite(domain.value).site?.name ?? domain.value)

// The host chips filter the list; empty means all.
const only = ref('')
const rows = computed(() =>
  admin.hosts.value
    .filter((host) => !only.value || host.name === only.value)
    .flatMap((host) => (admin.modules.value[host.name] ?? []).map((module) => ({ host, module }))),
)

const now = ref(Date.now())
let tick: ReturnType<typeof setInterval> | undefined
onMounted(() => (tick = setInterval(() => (now.value = Date.now()), 5000)))
onUnmounted(() => clearInterval(tick))
const age = computed(() =>
  admin.lastUpdated.value ? formatAge((now.value - admin.lastUpdated.value.getTime()) / 1000) : '',
)

function open(host: string, module: string): void {
  void router.push(`/admin/${encodeURIComponent(domain.value)}/${encodeURIComponent(host)}/${encodeURIComponent(module)}`)
}
</script>

<template>
  <div
    class="vh-100 overflow-auto text-light p-3"
    style="background-color: #111316; padding-top: calc(1rem + env(safe-area-inset-top)) !important; padding-bottom: calc(1rem + env(safe-area-inset-bottom) + var(--site-nav, 0px)) !important"
  >
    <div class="mx-auto" style="max-width: 720px">
      <div class="d-flex align-items-center gap-2 mb-3">
        <button type="button" class="btn btn-outline-secondary btn-sm" style="min-height: 36px" @click="leave(router, siteHome(domain))">Back</button>
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">Admin · {{ siteName }}</h1>
        <RouterLink
          v-if="hasAdminFeature(domain, 'all_logs') && !hasOverview(domain)"
          :to="logsPath(domain)"
          class="btn btn-outline-secondary btn-sm"
          style="min-height: 36px"
          >Logs</RouterLink
        >
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          style="min-height: 36px"
          :disabled="admin.loading.value"
          aria-label="Refresh"
          @click="admin.refresh()"
        >
          <i class="bi bi-arrow-clockwise"></i>
        </button>
      </div>

      <!-- Why there is nothing to show -->
      <div v-if="admin.error.value?.kind === 'signedOut'">
        <p class="text-muted small">Your login has ended. Sign in again to see the modules.</p>
        <AccountSection :return-to="route.fullPath" />
      </div>
      <div v-else-if="admin.error.value?.kind === 'forbidden'" class="alert alert-warning small">
        Your account has no admin access at {{ siteName }}.
      </div>
      <div v-else-if="admin.error.value?.kind === 'unavailable'" class="alert alert-secondary small">
        {{ siteName }} has no admin screens for this app.
      </div>
      <div v-else-if="admin.error.value" class="alert alert-danger small">
        {{ admin.error.value.kind === 'server' ? admin.error.value.message || `Server error ${admin.error.value.status}` : `Admin does not answer at ${siteName}.` }}
      </div>

      <template v-else>
        <p v-if="admin.loading.value && rows.length === 0" class="text-muted small">
          <span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…
        </p>

        <template v-else>
          <div class="d-flex flex-wrap align-items-baseline gap-2 mb-2 small">
            <span class="text-success">{{ admin.counts.value.running }} running</span>
            <span v-if="admin.counts.value.problems" class="text-danger">
              {{ admin.counts.value.problems }} with problems
            </span>
            <span class="text-secondary">{{ admin.counts.value.stopped }} stopped</span>
            <span class="text-muted ms-auto">updated {{ age }}</span>
          </div>

          <div v-if="admin.hosts.value.length > 1" class="d-flex flex-wrap gap-2 mb-3">
            <button
              type="button"
              class="btn btn-sm"
              style="min-height: 36px"
              :class="only === '' ? 'btn-primary' : 'btn-outline-secondary'"
              @click="only = ''"
            >
              All
            </button>
            <button
              v-for="host in admin.hosts.value"
              :key="host.name"
              type="button"
              class="btn btn-sm"
              style="min-height: 36px"
              :class="only === host.name ? 'btn-primary' : 'btn-outline-secondary'"
              @click="only = host.name"
            >
              {{ host.label }}
            </button>
          </div>

          <!-- A host that can't be read keeps its last data -->
          <div
            v-for="(hostError, host) in admin.hostErrors.value"
            :key="host"
            class="alert alert-warning py-2 small"
          >
            {{ host }} can't be read right now<span v-if="age"> (showing data from {{ age }})</span>.
          </div>

          <div
            v-for="{ host, module } in rows"
            :key="`${host.name}/${module.name}`"
            class="pyobs-card mb-2 d-flex align-items-center gap-2"
            style="min-height: 56px; cursor: pointer"
            role="button"
            @click="open(host.name, module.name)"
          >
            <span class="badge" :class="`bg-${statusColor(module.status)}`" style="min-width: 5.5rem">
              {{ module.restarting ? 'restarting' : module.status }}
            </span>
            <span class="flex-grow-1 text-truncate">{{ module.name }}</span>
            <span v-if="admin.hosts.value.length > 1" class="text-muted small">{{ host.label }}</span>
            <i class="bi bi-chevron-right text-secondary"></i>
          </div>
          <p v-if="rows.length === 0" class="text-muted small">No modules.</p>
        </template>
      </template>
    </div>
  </div>
</template>

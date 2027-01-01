<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import BackButton from '@/components/BackButton.vue'
import ServiceProblem from '@/components/portal/ServiceProblem.vue'
import { useKeycloak } from '@/composables/useKeycloak'
import { usePushNotifications } from '@/composables/usePushNotifications'
import { useSites } from '@/composables/useSites'
import { useHubSites } from '@/features/hub/useHubSites'
import { EVENTS, type NotificationEvent, type SettingsChange } from '@/features/notifications/api'
import { usePortalNotifications } from '@/features/notifications/usePortalNotifications'
import { leave } from '@/utils/navigateBack'

// What the user is told about their observations, per site: the settings are in its portal and count for all devices of the account.
const router = useRouter()
const { status } = useKeycloak()
const { registrationError } = usePushNotifications()
const { states, reload, save } = usePortalNotifications()
const { sites } = useHubSites()
const { getSite } = useSites()

const LABELS: Record<NotificationEvent, string> = { completed: 'Completed', failed: 'Failed', aborted: 'Aborted', started: 'Started' }

const loading = ref(false)
const notSaved = ref('')
async function load(): Promise<void> {
  loading.value = true
  notSaved.value = ''
  await reload(sites.value)
  loading.value = false
}
watch([status, () => sites.value.join()], () => status.value === 'signedIn' && void load(), { immediate: true })

// Sites whose portal doesn't know notifications, can't send any or refuses this account are left out.
const shown = computed(() =>
  sites.value.flatMap((domain) => {
    const state = states.value[domain]
    if (!state || state.error?.kind === 'notFound' || state.error?.kind === 'noAccess' || (state.settings && !state.settings.available)) return []
    return [{ domain, name: getSite(domain).site?.name ?? domain, ...state }]
  }),
)

const phoneProblem = computed(() => {
  if (!registrationError.value) return ''
  if (registrationError.value.startsWith('Push permission')) return "Notifications are off for this app in the phone's settings. Switch them on there and start the app again."
  return 'This phone could not be registered for notifications. Start the app again to try once more.'
})

async function change(domain: string, value: SettingsChange): Promise<void> {
  notSaved.value = ''
  if (!(await save(domain, value))) notSaved.value = domain
}

function mute(domain: string, code: string, muted: boolean): void {
  const projects = states.value[domain]?.settings?.projects ?? []
  void change(domain, { muted: projects.filter((p) => (p.code === code ? muted : p.muted)).map((p) => p.code) })
}
const checked = (event: Event) => (event.target as HTMLInputElement).checked
</script>

<template>
  <div class="screen text-light">
    <div class="mx-auto" style="max-width: 720px">
      <header class="d-flex align-items-center gap-2 mb-2">
        <BackButton @click="leave(router, '/hub')" />
        <h1 class="h6 mb-0 flex-grow-1">Notifications</h1>
        <button type="button" class="btn btn-outline-secondary icon" aria-label="Refresh" :disabled="loading" @click="load"><i class="bi bi-arrow-clockwise"></i></button>
      </header>

      <p v-if="phoneProblem" class="text-warning small" data-testid="notifications-phone">{{ phoneProblem }}</p>
      <p class="text-muted small">When an observation of one of your projects is:</p>

      <p v-if="shown.length === 0 && loading" class="text-muted small"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…</p>
      <p v-else-if="shown.length === 0" class="text-muted small" data-testid="notifications-none">None of your sites sends notifications.</p>

      <section v-for="site in shown" :key="site.domain" class="pyobs-card mb-3" :data-testid="`notifications-${site.domain}`">
        <h2 class="h6">{{ site.name }}</h2>
        <ServiceProblem v-if="site.error" :error="site.error" service="portal" missing="" />
        <fieldset v-if="site.settings" :disabled="site.saving">
          <label v-for="event in EVENTS" :key="event" class="form-check form-switch row-switch">
            <span class="flex-grow-1">{{ LABELS[event] }}</span>
            <input class="form-check-input" type="checkbox" role="switch" :checked="site.settings.events[event]" @change="change(site.domain, { events: { [event]: checked($event) } })" />
          </label>
          <h3 class="text-muted small mt-3 mb-1">Projects</h3>
          <p v-if="site.settings.projects.length === 0" class="text-muted small mb-0">You are not a member of a project here, so there are no notifications.</p>
          <label v-for="project in site.settings.projects" :key="project.code" class="form-check form-switch row-switch">
            <span class="flex-grow-1 text-break">{{ project.name }}</span>
            <input class="form-check-input" type="checkbox" role="switch" :checked="!project.muted" @change="mute(site.domain, project.code, !checked($event))" />
          </label>
        </fieldset>
        <p v-if="notSaved === site.domain" class="text-warning small mt-2 mb-0" data-testid="notifications-not-saved">The change may not have been saved.</p>
      </section>
      <p v-if="shown.length > 0" class="text-muted small">These settings count for all devices of your account.</p>
    </div>
  </div>
</template>

<style scoped>
.screen {
  height: 100vh;
  overflow: auto;
  padding: calc(0.5rem + env(safe-area-inset-top)) 0.5rem calc(0.5rem + env(safe-area-inset-bottom));
  background-color: #111316;
}
.icon {
  flex: none;
  width: 44px;
  height: 44px;
  padding: 0;
}
.row-switch {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-height: 44px;
  margin: 0;
  padding: 0;
}
.row-switch .form-check-input {
  flex: none;
  float: none;
  margin: 0;
}
</style>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AccountSection from '@/components/AccountSection.vue'
import BackButton from '@/components/BackButton.vue'
import ModuleNotifications from '@/components/notifications/ModuleNotifications.vue'
import ServiceProblem from '@/components/portal/ServiceProblem.vue'
import { useKeycloak } from '@/composables/useKeycloak'
import { usePushNotifications } from '@/composables/usePushNotifications'
import { domainOf, useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { useXmpp } from '@/composables/useXmpp'
import { useHubSites } from '@/features/hub/useHubSites'
import { EVENTS, type NotificationEvent, type SettingsChange } from '@/features/notifications/api'
import { phoneOn, setPhoneOn, setSiteOn, siteOn } from '@/features/notifications/switches'
import { usePortalNotifications } from '@/features/notifications/usePortalNotifications'
import { leave } from '@/utils/navigateBack'

// What the user is told about, per site, from two senders: its portal about observations (Keycloak login), and its PushNotifier module about
// errors (XMPP login). Each keeps the settings itself, for all devices of the account, so they can only be changed while it can be reached.
// The switch at the top and those of the sites are this app's own: another one on the same phone, e.g. the Dev app, has others.
const router = useRouter()
const { status } = useKeycloak()
const { registrationError, moduleSites } = usePushNotifications()
const { states, reload, save } = usePortalNotifications()
const { domains, sites } = useHubSites()
const { loginsOf } = useSiteList()
const { getSite, ensureSite } = useSites()
const { status: xmppStatus, jid } = useXmpp()
const connectedDomain = computed(() => (xmppStatus.value === 'connected' ? domainOf(jid.value) : ''))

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

watch(moduleSites, (list) => list.forEach((domain) => void ensureSite(domain)), { immediate: true })

// Null if the portal doesn't know notifications, can't send any or refuses this account.
function portalOf(domain: string) {
  const state = status.value === 'signedIn' ? states.value[domain] : undefined
  return !state || state.error?.kind === 'notFound' || state.error?.kind === 'noAccess' || (state.settings && !state.settings.available) ? null : state
}
// Why there is nothing about observations. Otherwise it would look as if the site had been forgotten.
function missingOf(domain: string): string {
  const state = states.value[domain]
  if (status.value !== 'signedIn' || portalOf(domain) || (!state && loading.value)) return ''
  if (state?.error?.kind === 'noAccess') return 'Your pyobs account has no access to the portal of this site.'
  if (state) return "The portal of this site can't send notifications yet."
  return getSite(domain).site ? 'This site has no portal that your pyobs account can use.' : 'The site could not be read.'
}
// All sites of the app. Without a pyobs login only those with an XMPP login: the others are about observations only.
// The list of sites has the connected one first: here nothing may change places when connecting. Not by name, which can arrive later.
const shown = computed(() =>
  [...new Set([...domains.value, ...moduleSites.value])]
    .sort()
    .map((domain) => {
      const modules = moduleSites.value.includes(domain) || loginsOf(domain).length > 0
      return { domain, name: getSite(domain).site?.name ?? domain, portal: portalOf(domain), missing: missingOf(domain), modules }
    })
    .filter((site) => status.value === 'signedIn' || site.modules),
)
const signedOut = computed(() => status.value === 'signedOut' && sites.value.length > 0)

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

      <section v-if="shown.length > 0" class="pyobs-card mb-3">
        <label class="form-check form-switch row-switch">
          <span class="flex-grow-1">Notifications in this app</span>
          <input class="form-check-input" type="checkbox" role="switch" :checked="phoneOn" data-testid="notifications-all" @change="setPhoneOn(checked($event))" />
        </label>
        <p v-if="!phoneOn" class="text-muted small mb-0">Nothing arrives, from no site. The choices below are kept.</p>
      </section>

      <p v-if="phoneProblem" class="text-warning small" data-testid="notifications-phone">{{ phoneProblem }}</p>

      <div v-if="signedOut" class="mb-3" data-testid="notifications-sign-in">
        <p class="text-muted small">Sign in to choose the notifications about your observations.</p>
        <AccountSection return-to="/notifications" />
      </div>
      <p v-if="shown.length === 0 && loading" class="text-muted small"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…</p>
      <p v-else-if="shown.length === 0 && !signedOut" class="text-muted small" data-testid="notifications-none">None of your sites sends notifications.</p>

      <fieldset v-for="site in shown" :key="site.domain" :disabled="!phoneOn" class="pyobs-card site mb-3" :data-testid="`notifications-${site.domain}`">
        <label class="form-check form-switch row-switch">
          <h2 class="h6 flex-grow-1 mb-0 text-break">{{ site.name }}</h2>
          <span v-if="site.domain === connectedDomain" class="badge text-bg-success" data-testid="notifications-connected">Connected</span>
          <input v-if="site.portal || site.modules || !siteOn(site.domain)" class="form-check-input" type="checkbox" role="switch" :checked="siteOn(site.domain)" :data-testid="`notifications-site-${site.domain}`" @change="setSiteOn(site.domain, checked($event))" />
        </label>
        <ModuleNotifications v-if="site.modules && !siteOn(site.domain) && phoneOn" off :domain="site.domain" class="mt-2" />
        <template v-if="site.missing && siteOn(site.domain)">
          <h3 class="part">Observations of your projects</h3>
          <p class="text-muted small mb-0" data-testid="notifications-missing">{{ site.missing }}</p>
        </template>
        <p v-else-if="!site.portal && !site.modules && loading" class="text-muted small mb-0">Loading…</p>
        <template v-if="site.portal && siteOn(site.domain)">
          <h3 class="part">Observations of your projects</h3>
          <ServiceProblem v-if="site.portal.error" :error="site.portal.error" service="portal" missing="" />
          <fieldset v-if="site.portal.settings" :disabled="site.portal.saving">
            <label v-for="event in EVENTS" :key="event" class="form-check form-switch row-switch">
              <span class="flex-grow-1">{{ LABELS[event] }}</span>
              <input class="form-check-input" type="checkbox" role="switch" :checked="site.portal.settings.events[event]" @change="change(site.domain, { events: { [event]: checked($event) } })" />
            </label>
            <h3 class="part mt-3">Projects</h3>
            <p v-if="site.portal.settings.projects.length === 0" class="text-muted small mb-0">You are not a member of a project here, so there are no notifications.</p>
            <label v-for="project in site.portal.settings.projects" :key="project.code" class="form-check form-switch row-switch">
              <span class="flex-grow-1 text-break">{{ project.name }}</span>
              <input class="form-check-input" type="checkbox" role="switch" :checked="!project.muted" @change="mute(site.domain, project.code, !checked($event))" />
            </label>
          </fieldset>
          <p v-if="notSaved === site.domain" class="text-warning small mt-2 mb-0" data-testid="notifications-not-saved">The change may not have been saved.</p>
        </template>

        <ModuleNotifications v-if="site.modules && siteOn(site.domain)" :domain="site.domain" :class="{ 'mt-3': site.portal || site.missing }" />
      </fieldset>
      <p v-if="shown.length > 0" class="text-muted small">The switch at the top and those of the sites only count for this app on this phone. All others belong to your account and count wherever you use it.</p>
    </div>
  </div>
</template>

<style scoped src="../components/notifications/switches.css"></style>
<style scoped>
.screen {
  height: 100vh;
  overflow: auto;
  padding: calc(0.5rem + env(safe-area-inset-top)) 0.5rem calc(0.5rem + env(safe-area-inset-bottom));
  background-color: #111316;
}
.site {
  min-width: 0;
}
.site:disabled {
  opacity: 0.5;
}
.icon {
  flex: none;
  width: 44px;
  height: 44px;
  padding: 0;
}
</style>

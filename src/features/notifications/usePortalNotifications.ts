import { computed, ref, watch } from 'vue'
import type { Router } from 'vue-router'
import { App } from '@capacitor/app'
import { useKeycloak } from '@/composables/useKeycloak'
import { portalAdapterOf } from '@/composables/usePortalAdapter'
import { usePushNotifications } from '@/composables/usePushNotifications'
import { useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { appFeatures } from '@/features/hub/appOnly'
import { useHubSites } from '@/features/hub/useHubSites'
import type { TaskError } from '@/features/portal/api'
import { beforeLogout } from '@/utils/beforeLogout'
import {
  changeSettings,
  fetchSettings,
  pageOfMessage,
  registerDevice,
  removeDevice,
  type NotificationSettings,
  type SettingsChange,
} from './api'
import { registrations, setRegistration, setStaleToken, staleToken } from './registry'
import { phoneOn, sitesOff, wanted } from './switches'

// Notifications from the portals of the user's sites. The device is registered with each portal that can send, for the account that is
// signed in, and removed when it signs out or the notifications are switched off (switches.ts). The same token is used for the notifications of the XMPP side (usePushNotifications.ts).
// See specs/plans/2027-01-01-app-for-observers.md.

// Signing out waits no longer than this for the portals.
export const LOGOUT_WAIT_MS = 5_000

type SiteState = { settings: NotificationSettings | null; error: TaskError | null; saving: boolean }
const states = ref<Record<string, SiteState>>({})

// Registered since the app was started: once is enough.
let confirmed = new Set<string>()
let initialized = false
let leaving = false
let running: Promise<void> | null = null
let again = false
// Answers for an account that is gone are thrown away.
let generation = 0

const currentUser = (): string => (useKeycloak().status.value === 'signedIn' ? useKeycloak().username.value : '')
const savedDomains = (): string[] => useSiteList().sites.value.map((s) => s.domain)

async function load(domain: string): Promise<void> {
  const started = generation
  const api = await portalAdapterOf(domain)
  const result = api ? await fetchSettings(api) : null
  if (started !== generation) return
  const before = states.value[domain]
  // A change that is being saved brings its own answer.
  if (before?.saving) return
  if (!result) delete states.value[domain]
  else states.value[domain] = result.ok ? { settings: result.value, error: null, saving: false } : { settings: before?.settings ?? null, error: result.error, saving: false }
}

async function register(domain: string, user: string, token: string): Promise<void> {
  const key = `${domain} ${user} ${token}`
  const api = confirmed.has(key) ? null : await portalAdapterOf(domain)
  if (!api || leaving || user !== currentUser() || !wanted(domain)) return
  // Noted first: without an answer, the portal may have it anyway.
  setRegistration(domain, { user, token })
  const result = await registerDevice(api, token, domain, useSites().getSite(domain).site?.name ?? domain)
  if (result.ok) confirmed.add(key)
}

async function remove(domain: string, token: string): Promise<void> {
  // Without an answer it may be gone anyway, so it has to be registered again.
  for (const key of [...confirmed]) if (key.startsWith(`${domain} `)) confirmed.delete(key)
  const api = await portalAdapterOf(domain)
  if (api && (await removeDevice(api, token)).ok) setRegistration(domain, null)
}

async function syncOnce(domains: string[]): Promise<void> {
  const user = currentUser()
  if (!user || leaving) return
  const saved = savedDomains()
  const removals: Promise<void>[] = []
  for (const [domain, entry] of Object.entries(registrations())) {
    if (entry.user !== user) {
      // The login before ended without signing out. Its portals can't be told with this one.
      setRegistration(domain, null)
      setStaleToken(entry.token)
    } else if (!saved.includes(domain) || !wanted(domain)) removals.push(remove(domain, entry.token))
  }
  void renewStale()
  await Promise.all([
    ...removals,
    ...domains.map(async (domain) => {
      // One that can't send may have got its key since.
      if (!states.value[domain]?.settings?.available) await load(domain)
      const token = usePushNotifications().token.value
      if (token && wanted(domain) && states.value[domain]?.settings?.available) await register(domain, user, token)
    }),
  ])
}

// One at a time. What changes meanwhile is looked at afterwards.
function sync(domains: () => string[]): void {
  if (running) {
    again = true
    return
  }
  running = syncOnce(domains())
    .catch(() => {})
    .finally(() => {
      running = null
      if (again) {
        again = false
        sync(domains)
      }
    })
}

// Needs a connection but no login. Whether it worked shows in the next token, otherwise it is tried again later.
async function renewStale(): Promise<void> {
  const stale = staleToken()
  const { token, renewToken } = usePushNotifications()
  if (!stale || !token.value) return
  if (token.value !== stale) setStaleToken(null)
  else if (navigator.onLine) await renewToken()
}

async function leave(): Promise<void> {
  leaving = true
  const entries = () => Object.entries(registrations())
  const removed = (async () => {
    await running
    await Promise.all(entries().map(([domain, entry]) => remove(domain, entry.token)))
  })().catch(() => {})
  await Promise.race([removed, new Promise((resolve) => setTimeout(resolve, LOGOUT_WAIT_MS))])
  for (const [domain, entry] of entries()) {
    setRegistration(domain, null)
    setStaleToken(entry.token)
  }
  void renewStale()
}

export function usePortalNotifications() {
  const available = computed(() => Object.values(states.value).some((s) => s.settings?.available))

  function initialize(router: Router): void {
    if (initialized || !appFeatures()) return
    initialized = true
    const { status, username } = useKeycloak()
    const { token, tapped } = usePushNotifications()
    const { sites } = useHubSites()
    const again = () => sync(() => sites.value)

    beforeLogout(leave)
    watch([status, username], () => {
      generation++
      states.value = {}
      confirmed = new Set()
      leaving = false
    }, { flush: 'sync' })
    watch([status, username, token, () => sites.value.join(), phoneOn, sitesOff], again, { immediate: true })
    watch(token, () => void renewStale(), { immediate: true })
    // What failed is tried again.
    void App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return
      void renewStale()
      again()
    })
    window.addEventListener('online', () => void renewStale())

    watch(tapped, (message) => {
      const page = message && pageOfMessage(message.data, savedDomains())
      // A tap can start the app: its first page comes first, so that there is a way back.
      if (page) void router.isReady().then(() => router.push(page))
    }, { immediate: true })
  }

  // Everything again, for the settings page.
  const reload = (domains: string[]): Promise<void> => Promise.all(domains.map(load)).then(() => {})

  // Shown at once, and taken back if the portal doesn't accept it. Whether it was saved.
  async function save(domain: string, change: SettingsChange): Promise<boolean> {
    const state = states.value[domain]
    if (!state?.settings || state.saving) return false
    const started = generation
    const before = state.settings
    states.value[domain] = {
      settings: {
        ...before,
        events: { ...before.events, ...change.events },
        projects: change.muted ? before.projects.map((p) => ({ ...p, muted: change.muted!.includes(p.code) })) : before.projects,
      },
      error: null,
      saving: true,
    }
    const api = await portalAdapterOf(domain)
    const result = api ? await changeSettings(api, change) : null
    if (started !== generation) return false
    states.value[domain] = { settings: result?.ok ? result.value : before, error: null, saving: false }
    // Without an answer it may have been saved.
    if (!result?.ok) await load(domain)
    return result?.ok ?? false
  }

  return { states: computed(() => states.value), available, initialize, reload, save }
}

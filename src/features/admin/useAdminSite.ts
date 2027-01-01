import { computed, ref, watch } from 'vue'
import { useSites } from '@/composables/useSites'
import { useKeycloak } from '@/composables/useKeycloak'
import { useSiteList } from '@/composables/useSiteList'
import { isRefused } from '@/features/hub/siteAccess'
import { mayReceiveToken } from '@/utils/tokenDestinations'
import { API_VERSION, fetchAppInfo } from '@/features/admin/api'

// Which sites have admin screens for this app: the site file names an `admin` service with an
// `api` URL, the URL may get a token, and the server says it speaks API version 1 with tokens.
// Anything else: no admin entry for that site, no error. Asked once per site and app session.

// 'incompatible': it answered, but not with what this app needs. 'unavailable': no answer, or no admin service.
export type Availability = 'checking' | 'available' | 'unavailable' | 'incompatible'

const state = ref<Record<string, Availability>>({})
const features = ref<Record<string, string[]>>({})
const apis = new Map<string, string>()
const checks = new Map<string, Promise<void>>()
// A site that didn't answer (offline, restarting) is asked again after a while.
const checkedAt = new Map<string, number>()
export const RECHECK_MS = 60_000

export function siteAdminApi(domain: string): string | null {
  const service = useSites()
    .getSite(domain)
    .site?.services.find((s) => s.type === 'admin')
  return service?.api && mayReceiveToken(service.api) ? service.api : null
}

// `force`: a site that didn't answer is asked again now, not after RECHECK_MS (the refresh button).
export function checkAdmin(domain: string, options: { force?: boolean } = {}): Promise<void> {
  const key = domain.toLowerCase()
  const known = checks.get(key)
  const unavailable = state.value[key] === 'unavailable' || state.value[key] === 'incompatible'
  const recent = Date.now() - (checkedAt.get(key) ?? 0) < RECHECK_MS
  if (known && (!unavailable || (recent && !options.force))) {
    return known
  }
  state.value = { ...state.value, [key]: 'checking' }
  // The site file first: a site may never have been looked at in this session.
  const check = useSites()
    .ensureSite(key)
    .then(async () => {
      const api = siteAdminApi(key)
      const info = api ? await fetchAppInfo(api) : null
      const ok = api !== null && info !== null && info.apiVersion === API_VERSION && info.bearer
      if (ok) {
        apis.set(key, api)
        features.value = { ...features.value, [key]: info.features }
      }
      checkedAt.set(key, Date.now())
      state.value = { ...state.value, [key]: ok ? 'available' : info ? 'incompatible' : 'unavailable' }
    })
  checks.set(key, check)
  return check
}

// For tests and for a new site file.
export function resetAdminChecks(): void {
  state.value = {}
  features.value = {}
  apis.clear()
  checks.clear()
  checkedAt.clear()
}

export function adminApi(domain: string): string | null {
  return apis.get(domain.toLowerCase()) ?? null
}

// What the site's web-admin says it can do, e.g. `all_logs` (web-admin >= 2.11.0).
export function hasAdminFeature(domain: string, feature: string): boolean {
  return features.value[domain.toLowerCase()]?.includes(feature) ?? false
}

export function adminAvailability(domain: string): Availability {
  return state.value[domain.toLowerCase()] ?? 'checking'
}

export function isAdminAvailable(domain: string): boolean {
  return state.value[domain.toLowerCase()] === 'available'
}

// The admin entry points (More, sidebar, site list): shown when the site has admin screens and
// the user is signed in, or has been before, so that the silent login can bring them back. Not where the
// site's web-admin has refused the account (only the hub, so the app, finds that out).
export function useAdminEntry() {
  const { status, hasLoggedInBefore } = useKeycloak()
  const { activeSite } = useSiteList()

  const domain = computed(() => activeSite.value?.domain ?? '')
  watch(domain, (value) => value && void checkAdmin(value), { immediate: true })
  const visible = (siteDomain: string): boolean =>
    isAdminAvailable(siteDomain) && !isRefused(siteDomain, 'admin') && (status.value === 'signedIn' || hasLoggedInBefore())

  return {
    activeDomain: computed(() => (domain.value && visible(domain.value) ? domain.value : null)),
    visible,
    check: checkAdmin,
  }
}

import { computed, watch } from 'vue'
import { useKeycloak } from '@/composables/useKeycloak'
import { useProfiles } from '@/composables/useProfiles'
import { useSites } from '@/composables/useSites'
import { mayReceiveToken } from '@/utils/tokenDestinations'

function siteHasService(domain: string): boolean {
  return (
    useSites()
      .getSite(domain)
      .site?.services.some((s) => (s.type === 'admin' || s.type === 'portal') && s.api !== undefined && mayReceiveToken(s.api)) ?? false
  )
}

// Which sites get a card on the hub: the domains of the user's profiles whose site file names an
// admin or portal service with an `api` URL that may get a token. The active profile's site comes
// first, then the order of the profile list. Plain and synchronous (the cached site files), so the
// router can ask it too.
export function hubDomains(): string[] {
  const { profiles, activeProfile } = useProfiles()
  const all = profiles.value.map((p) => p.domain.toLowerCase()).filter(Boolean)
  const first = activeProfile.value?.domain.toLowerCase()
  return [...new Set(first ? [first, ...all] : all)]
}

export function hubSites(): string[] {
  return hubDomains().filter(siteHasService)
}

export function useHubSites() {
  const { ensureSite } = useSites()
  const domains = computed(hubDomains)

  // A profile may never have been looked at in this session, so its site file may be missing.
  watch(domains, (list) => list.forEach((domain) => void ensureSite(domain)), { immediate: true })

  const sites = computed(() => domains.value.filter(siteHasService))

  return { sites }
}

// The entry points (More, sidebar): shown when there is a site to show and the user is signed in, or
// has been before, so that the silent login can bring it back.
export function useHubEntry() {
  const { sites } = useHubSites()
  const { status, hasLoggedInBefore } = useKeycloak()
  const visible = computed(() => sites.value.length > 0 && (status.value === 'signedIn' || hasLoggedInBefore()))
  return { visible }
}

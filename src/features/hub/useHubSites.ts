import { computed, watch } from 'vue'
import { useKeycloak } from '@/composables/useKeycloak'
import { useLoginServer } from '@/composables/useLoginServer'
import { useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { appFeatures } from '@/features/hub/appOnly'
import { mayReceiveToken } from '@/utils/tokenDestinations'

function siteHasService(domain: string): boolean {
  const site = useSites().getSite(domain).site
  // A site that uses another login server would only answer 401.
  if (!site?.keycloak || site.keycloak.issuer !== useLoginServer().chosen.value?.issuer) return false
  return site.services.some((s) => (s.type === 'admin' || s.type === 'portal') && s.api !== undefined && mayReceiveToken(s.api))
}

// Which sites get a card on the hub: the user's saved sites (with or without an XMPP login) whose site
// file names an admin or portal service with an `api` URL that may get a token. The active site comes
// first, then the order of the site list; a site with `hub: false` gets none. Plain and synchronous (the cached site files), so the
// router can ask it too.
export function hubDomains(): string[] {
  const { sites, activeSite } = useSiteList()
  const all = sites.value.filter((s) => s.hub !== false).map((s) => s.domain).filter(Boolean)
  const first = activeSite.value && activeSite.value.hub !== false ? activeSite.value.domain : undefined
  return [...new Set(first ? [first, ...all] : all)]
}

export function hubSites(): string[] {
  return appFeatures() ? hubDomains().filter(siteHasService) : []
}

export function useHubSites() {
  const { ensureSite } = useSites()
  const domains = computed(hubDomains)

  // A site may never have been looked at in this session, so its site file may be missing.
  watch(domains, (list) => list.forEach((domain) => void ensureSite(domain)), { immediate: true })

  const sites = computed(() => domains.value.filter(siteHasService))

  return { domains, sites }
}

// Whether the app starts on the hub, its page "Sites": for everyone who is signed in with a pyobs account, or has been before, so that the
// silent login can bring it back. The others, and the web version, have the list of ConnectionsView.vue.
export function startsOnHub(): boolean {
  return appFeatures() && useKeycloak().hasLoggedInBefore()
}

// The entry points (More, sidebar).
export function useHubEntry() {
  const { status } = useKeycloak()
  const visible = computed(() => appFeatures() && (status.value === 'signedIn' || startsOnHub()))
  return { visible }
}

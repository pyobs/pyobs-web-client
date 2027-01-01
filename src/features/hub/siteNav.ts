import { computed } from 'vue'
import { domainOf, useSiteList } from '@/composables/useSiteList'
import { useKeycloak } from '@/composables/useKeycloak'
import { useSites } from '@/composables/useSites'
import { useXmpp } from '@/composables/useXmpp'
import { isRefused } from '@/features/hub/siteAccess'
import { hubSites } from '@/features/hub/useHubSites'
import { weatherApiOf } from '@/features/weather/api'
import { pipelineIn } from '@/features/reduction/api'
import { webcamsOf } from '@/features/webcams/webcams'
import { overviewPath } from '@/utils/navigateBack'
import type { SiteInfo } from '@/utils/siteInfo'
import { mayReceiveToken } from '@/utils/tokenDestinations'

// The bar at the bottom of a site's pages (at the left in wide windows). Its entries are what one can do there, not the services behind them: the portal is
// behind several, the modules are both web-admin and XMPP. The site file decides which ones a site has, and a service that refuses the
// account has none (siteAccess.ts).
export type SiteTab = 'overview' | 'logs' | 'xmpp' | 'events' | 'shell' | 'schedule' | 'tasks' | 'reservations' | 'archive' | 'reduction' | 'weather' | 'webcams'
export type SiteNavEntry = { tab: SiteTab; label: string; icon: string; path: string; connected?: boolean }

declare module 'vue-router' {
  interface RouteMeta {
    // The page is the main page of a service, with the bar.
    siteTab?: SiteTab
    // A page behind the main page of a service: with the rail of wide windows, without the bar of phones.
    siteSection?: SiteTab
  }
}

export const modulesPath = (domain: string): string => `/xmpp/${encodeURIComponent(domain)}`

export const eventsPath = (domain: string): string => `/events/${encodeURIComponent(domain)}`

export const shellPath = (domain: string): string => `/shell/${encodeURIComponent(domain)}`

export const logsPath = (domain: string): string => `/logs/${encodeURIComponent(domain)}`

export const reservationsPath = (domain: string): string => `/reservations/${encodeURIComponent(domain)}`

// Whether the site's telescope can be reserved. Only the site file says so: a portal with reservations switched off answers
// like one that has none.
export const hasReservations = (site: SiteInfo | undefined, allowed: (url: string) => boolean = mayReceiveToken): boolean =>
  site?.services.some((s) => s.type === 'portal' && s.reservations === true && s.api !== undefined && allowed(s.api)) ?? false

export function siteNavEntries(domain: string, site: SiteInfo | undefined, allowed: (url: string) => boolean = mayReceiveToken): SiteNavEntry[] {
  const d = encodeURIComponent(domain)
  // These get the login token.
  const has = (type: string, address: 'api' | 'any' = 'api'): boolean =>
    site?.services.some((s) => {
      const url = address === 'any' ? (s.api ?? s.url) : s.api
      return s.type === type && url !== undefined && allowed(url)
    }) ?? false
  const portal = has('portal')
  // An XMPP server in the site file is not enough: without a login there, its modules are out of reach.
  const login = useSiteList().loginsOf(domain).length > 0
  const modules = login || (has('admin') && !isRefused(domain, 'admin'))
  const all: (SiteNavEntry & { shown: boolean })[] = [
    { tab: 'overview', label: 'Overview', icon: 'bi-speedometer2', path: overviewPath(domain), shown: true },
    // From web-admin or, without it, from the modules themselves.
    { tab: 'logs', label: 'Logs', icon: 'bi-journal-text', path: logsPath(domain), shown: modules },
    { tab: 'xmpp', label: 'Modules', icon: 'bi-joystick', path: modulesPath(domain), shown: modules },
    // Only over XMPP. Also without a connection, or the bar would change with every connect.
    { tab: 'events', label: 'Events', icon: 'bi-broadcast', path: eventsPath(domain), shown: login },
    { tab: 'shell', label: 'Shell', icon: 'bi-terminal', path: shellPath(domain), shown: login },
    { tab: 'schedule', label: 'Schedule', icon: 'bi-calendar3', path: `/portal/${d}/schedule`, shown: portal },
    { tab: 'tasks', label: 'Tasks', icon: 'bi-list-task', path: `/portal/${d}`, shown: portal },
    // "Reservation" is too wide for the bar.
    { tab: 'reservations', label: 'Reserved', icon: 'bi-bookmark', path: reservationsPath(domain), shown: hasReservations(site, allowed) },
    // The observations whose frames it shows come from the portal.
    { tab: 'archive', label: 'Archive', icon: 'bi-images', path: `/portal/${d}/observations`, shown: portal && has('archive', 'any') },
    { tab: 'reduction', label: 'Reduction', icon: 'bi-layers', path: `/reduction/${d}`, shown: pipelineIn(site, allowed) !== null && !isRefused(domain, 'pipeline') },
    { tab: 'weather', label: 'Weather', icon: 'bi-cloud-sun', path: `/site-weather/${d}`, shown: weatherApiOf(site) !== null },
    { tab: 'webcams', label: 'Webcams', icon: 'bi-camera-video', path: `/webcams/${d}`, shown: webcamsOf(site).length > 0 },
  ]
  return all.filter((e) => e.shown).map(({ shown: _shown, ...entry }) => entry)
}

// Whether the site has an overview: it is on the hub (app only).
export const hasOverview = (domain: string): boolean => hubSites().includes(domain.toLowerCase())

// Where "Back" leads from the main page of a service that was opened directly.
export const siteHome = (domain: string): string => (hasOverview(domain) ? overviewPath(domain) : '/')

// Whether the modules of a site are pages of the site (its bar, pages with "Back") instead of the app's old XMPP part with a
// navigation of its own (AppLayout.vue): like the hub as start screen, for someone who is or was signed in with Keycloak.
// Everyone else, and the web version, keeps the old one. See specs/plans/2026-12-27-modules-in-site-shell.md.
export function inSiteShell(domain: string): boolean {
  const { status, hasLoggedInBefore } = useKeycloak()
  return domain !== '' && hasOverview(domain) && (status.value === 'signedIn' || hasLoggedInBefore())
}

// The site of the current XMPP connection (or attempt), if its modules are pages of the site.
export function shellSite(): string {
  const jid = useXmpp().jid.value
  const domain = jid ? domainOf(jid) : ''
  return inSiteShell(domain) ? domain : ''
}

export function useSiteNav(domain: () => string) {
  const { status, jid } = useXmpp()
  return computed(() => {
    if (!domain() || !hasOverview(domain())) return []
    const connected = status.value === 'connected' && domainOf(jid.value) === domain().toLowerCase()
    return siteNavEntries(domain(), useSites().getSite(domain()).site).map((e) => (e.tab === 'xmpp' ? { ...e, connected } : e))
  })
}

import { App } from '@capacitor/app'
import { useLoginServer } from '@/composables/useLoginServer'
import { useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'

// Fresh site files (pyobs.json) for all saved sites, but only those not read within the last hour: what
// the hub, the widgets and the links are built from can change after the app has started.
export function refreshSitesIfStale(): void {
  const { sites } = useSiteList()
  const { refreshStale } = useSites()
  for (const domain of new Set(sites.value.map((s) => s.domain).filter(Boolean))) {
    void refreshStale(domain)
  }
  // And the login server's list of the domains that may get a token.
  void useLoginServer().refreshStale()
}

// At the start, when the app comes back from the background, and every 10 min while it runs (each time
// only what is older than an hour is asked).
export function startSiteRefresh(): void {
  refreshSitesIfStale()
  setInterval(refreshSitesIfStale, 10 * 60_000)
  void App.addListener('appStateChange', ({ isActive }) => {
    if (isActive) refreshSitesIfStale()
  })
}

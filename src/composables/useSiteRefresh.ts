import { App } from '@capacitor/app'
import { useProfiles } from '@/composables/useProfiles'
import { useSites } from '@/composables/useSites'

// Fresh site files (pyobs.json) for all saved profiles, but only those not read within the last hour: what
// the hub, the widgets and the links are built from can change after the app has started.
export function refreshSitesIfStale(): void {
  const { profiles } = useProfiles()
  const { refreshStale } = useSites()
  for (const domain of new Set(profiles.value.map((p) => p.domain.toLowerCase()).filter(Boolean))) {
    void refreshStale(domain)
  }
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

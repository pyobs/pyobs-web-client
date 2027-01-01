import { watch } from 'vue'
import { useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { syncWeatherInstances, type WeatherInstance } from '@/native/weatherWidget'

// The weather services of the site files of all saved sites (also those without an XMPP login), named
// after the site's label, else the name from the site file, else its domain. A site without a site file or
// weather service adds nothing.
export function siteWeatherInstances(): WeatherInstance[] {
  const out: WeatherInstance[] = []
  for (const entry of useSiteList().sites.value) {
    const site = useSites().getSite(entry.domain).site
    for (const service of site?.services ?? []) {
      if (service.type === 'weather') out.push({ url: service.url, label: entry.label || site?.name || entry.domain })
    }
  }
  return out
}

// Called once at app start (main.ts), so the widgets get the current list after an install or upgrade, and again when a site is added,
// removed or renamed, or its site file changes.
export function syncWeatherWidgets(): Promise<void> {
  // The links to other web apps of 0.36.0 and before, which could also name weather pages.
  for (const key of ['pyobs_site_linked_apps', 'pyobs_linked_apps']) localStorage.removeItem(key)
  watch([useSiteList().sites, useSites().sites], () => void syncWeatherInstances(siteWeatherInstances()))
  return syncWeatherInstances(siteWeatherInstances())
}

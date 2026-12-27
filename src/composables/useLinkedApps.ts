import { ref, computed, watch } from 'vue'
import { Strophe } from 'strophe.js'
import { useXmpp } from '@/composables/useXmpp'
import { domainOf, useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import type { SiteService } from '@/utils/siteInfo'
import { syncWeatherInstances, type WeatherInstance } from '@/native/weatherWidget'

// Plain external links to other pyobs web apps (web-admin/portal/weather, or anything a site
// wants to add) — see specs/design/embedded-app-auth.md (issue #48). No auth mechanism of its
// own: the browser owns SSO once the link is a real external navigation, so this composable is
// just an editable list, same shape as useVfsConfig.ts's endpoints (localStorage, per-account,
// plain CRUD) minus the secret-handling half (nothing here is sensitive).
export type LinkedApp = {
  label: string
  url: string
  icon?: string
  // 'weather' marks a pyobs-weather instance, the candidate list for the Android home-screen
  // widgets (specs/plans/2026-09-28-android-weather-widget.md). An explicit field rather than
  // matching the label, which the user can edit freely.
  kind?: LinkedAppKind
}

export type LinkedAppKind = 'weather' | 'other'

const LINKED_APPS_KEY = 'pyobs_site_linked_apps'
// Keyed by bare JID in 0.19.0 and before. Read once to migrate, then kept up to date for one release so
// that a downgrade still finds the links (design question 7 and 11).
const OLD_LINKED_APPS_KEY = 'pyobs_linked_apps'

// Keyed by lowercase site domain: the links belong to the site, so they also exist for a site without
// an XMPP login (specs/design/xmpp-login-and-sites.md, question 7).
export type LinkedAppsStore = Record<string, LinkedApp[]>

// Best guess for entries stored before `kind` existed: the seeded weather link, and any site
// following the same `weather.<domain>` naming, is a pyobs-weather instance.
export function guessKind(url: string): LinkedAppKind {
  try {
    return new URL(url).hostname.startsWith('weather.') ? 'weather' : 'other'
  } catch {
    return 'other'
  }
}

// One-time backfill of `kind` for entries stored before it existed. Every entry comes out with a
// `kind`, so once written back this never guesses again and the user's choice wins.
export function migrateLinkedApps(store: LinkedAppsStore): { store: LinkedAppsStore; changed: boolean } {
  let changed = false
  const next: LinkedAppsStore = {}
  for (const [key, apps] of Object.entries(store)) {
    next[key] = apps.map((app) => {
      if (app.kind) return app
      changed = true
      return { ...app, kind: guessKind(app.url) }
    })
  }
  return { store: next, changed }
}

function readStore(key: string): LinkedAppsStore | null {
  let raw: unknown
  try {
    raw = JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as LinkedAppsStore) : null
}

// The old per-JID store becomes one list per domain: all links of the logins on a domain, as a union,
// a duplicate (same label and URL) once. Nothing is dropped.
export function linkedAppsByDomain(old: LinkedAppsStore): LinkedAppsStore {
  const out: LinkedAppsStore = {}
  for (const [bareJid, apps] of Object.entries(old)) {
    const domain = domainOf(bareJid)
    if (!domain || !Array.isArray(apps)) continue
    const list = out[domain] ?? []
    for (const app of apps) {
      if (!list.some((a) => a.label === app.label && a.url === app.url)) list.push(app)
    }
    out[domain] = list
  }
  return out
}

function loadStore(): LinkedAppsStore {
  const stored = readStore(LINKED_APPS_KEY)
  const source = stored ?? linkedAppsByDomain(readStore(OLD_LINKED_APPS_KEY) ?? {})
  const { store, changed } = migrateLinkedApps(source)
  if (changed || (!stored && Object.keys(store).length)) localStorage.setItem(LINKED_APPS_KEY, JSON.stringify(store))
  return store
}

const store = ref<LinkedAppsStore>(loadStore())

// Downgrade: every login of the domain gets a copy of its site's list in the old per-JID store. Entries
// of JIDs that are not logins any more are left as they are.
function writeOldStore(domain: string, apps: LinkedApp[]): void {
  const old = readStore(OLD_LINKED_APPS_KEY) ?? {}
  for (const login of useSiteList().loginsOf(domain)) old[Strophe.getBareJidFromJid(login.jid) ?? login.jid] = apps
  localStorage.setItem(OLD_LINKED_APPS_KEY, JSON.stringify(old))
}

function persist(domain: string, apps: LinkedApp[]): void {
  store.value = { ...store.value, [domain]: apps }
  localStorage.setItem(LINKED_APPS_KEY, JSON.stringify(store.value))
  writeOldStore(domain, apps)
  syncWidgets()
}

// Called when a site is removed: its links go with it.
export function removeLinkedApps(domain: string): void {
  const d = domain.toLowerCase()
  if (!(d in store.value)) return
  const { [d]: _gone, ...rest } = store.value
  store.value = rest
  localStorage.setItem(LINKED_APPS_KEY, JSON.stringify(rest))
  syncWidgets()
}

// Site names by domain, for the widgets' labels (see weatherInstances()): the site's label, else the
// label of its first login (what the user called the connection before), else the name from the site file.
function siteLabels(): Record<string, string> {
  const labels: Record<string, string> = {}
  const { sites, loginsOf } = useSiteList()
  for (const site of sites.value) {
    const label = site.label || loginsOf(site.domain).find((l) => l.label)?.label || useSites().getSite(site.domain).site?.name
    if (label) labels[site.domain] = label
  }
  return labels
}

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

function syncWidgets(): Promise<void> {
  return syncWeatherInstances(store.value, siteLabels(), siteWeatherInstances())
}

// Called once at app start (main.ts), so the widgets get the current list after an install or
// upgrade without the user having to touch a link first. Also re-syncs when a site or login is
// renamed, since that name can be a widget label.
export function syncWeatherWidgets(): Promise<void> {
  // A renamed site or login can be a widget label, and a changed site list or site file changes the instances.
  watch([useSiteList().sites, useSiteList().logins, useSites().sites], () => void syncWidgets())
  return syncWidgets()
}

const SERVICE_LABELS: Record<string, string> = { portal: 'Portal', admin: 'Web Admin', weather: 'Weather', archive: 'Archive', pipeline: 'Reduction' }

function serviceLink({ type, url }: SiteService): LinkedApp {
  return {
    label: SERVICE_LABELS[type] ?? type,
    url,
    icon: new URL('/favicon.ico', url).href,
    kind: type === 'weather' ? 'weather' : 'other',
  }
}

// From the site file if there is one. Otherwise domain-guessed defaults, confirmed against real fleet deployments (see the design doc's
// "Extended" section) — pre-filled, never silently trusted: the user sees and can edit/delete
// every one of these like any other entry the moment they're seeded.
function seedDefaults(domain: string): void {
  const services = useSites().getSite(domain).site?.services ?? []
  if (services.length) {
    persist(domain, services.map(serviceLink))
    return
  }
  persist(domain, [
    { label: 'Weather', url: `https://weather.${domain}`, icon: `https://weather.${domain}/favicon.ico`, kind: 'weather' },
    { label: 'Portal', url: `https://observe.${domain}`, icon: `https://observe.${domain}/favicon.ico`, kind: 'other' },
    { label: 'Web Admin', url: `https://admin.${domain}`, icon: `https://admin.${domain}/favicon.ico`, kind: 'other' },
  ])
}

export function useLinkedApps() {
  const { jid } = useXmpp()
  const { activeSite } = useSiteList()
  // The site of the XMPP account that is connected, else the active site: the links also work for a
  // site without an XMPP login.
  const domain = computed(() => (jid.value ? domainOf(jid.value) : (activeSite.value?.domain ?? '')))

  // First time this site's ever been seen (no stored entry at all, not even an empty array
  // from a user who deleted everything) — seed the defaults. A watcher, not a
  // side effect inside the computed below, so `linkedApps` stays a pure read of `store`.
  watch(
    domain,
    (value) => {
      if (!value || store.value[value]) return
      seedDefaults(value)
    },
    { immediate: true },
  )

  const linkedApps = computed<LinkedApp[]>(() => (domain.value ? (store.value[domain.value] ?? []) : []))

  function addLink(app: LinkedApp): void {
    if (!domain.value) return
    persist(domain.value, [...linkedApps.value, app])
  }

  function updateLink(index: number, app: LinkedApp): void {
    if (!domain.value) return
    const next = [...linkedApps.value]
    next[index] = app
    persist(domain.value, next)
  }

  function removeLink(index: number): void {
    if (!domain.value) return
    persist(
      domain.value,
      linkedApps.value.filter((_, i) => i !== index),
    )
  }

  return { linkedApps, addLink, updateLink, removeLink }
}

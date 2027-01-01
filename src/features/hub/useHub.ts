import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { App } from '@capacitor/app'
import { useKeycloak } from '@/composables/useKeycloak'
import { useSites } from '@/composables/useSites'
import {
  call,
  endpoint,
  paths,
  parseMe,
  parseStatuses,
  type AdminError,
  type AdminHost,
} from '@/features/admin/api'
import { adminApi, checkAdmin } from '@/features/admin/useAdminSite'
import { countModules, problemModules, type ModuleCounts } from '@/features/admin/format'
import {
  loadHubCache,
  onHubCacheCleared,
  removeSiteCache,
  saveSiteCache,
  type HostCache,
  type ObservationCache,
  type ObservationPart,
  type RoofCache,
  type WeatherCache,
} from '@/features/hub/hubCache'
import { fetchRoofs, motionOf } from '@/features/hub/roofApi'
import { forgetAccess, isRefused, setRefused } from '@/features/hub/siteAccess'
import { fetchWeather, type WeatherError } from '@/features/hub/weatherApi'
import {
  fetchCurrentAndNext,
  fetchIsSuperuser,
  fetchStatus,
  fetchTaskName,
  type PortalError,
  type PortalObservation,
  type TelescopeStatus,
} from '@/features/hub/portalApi'
import { weatherApiOf } from '@/features/weather/api'
import { mayReceiveToken } from '@/utils/tokenDestinations'
import { useHubSites } from '@/features/hub/useHubSites'

export const HUB_POLL_MS = 30_000
export const HUB_MAX_POLL_MS = 300_000
// `app/me/` and everything but `statuses`. A remote host can need a few seconds for `statuses`
// (3 s measured at MONET South, 2026-12-09), so that one gets more time.
export const REQUEST_TIMEOUT_MS = 5_000
export const STATUSES_TIMEOUT_MS = 10_000
// The host list is read again after this long, in the background.
export const HOSTS_MAX_AGE_MS = 10 * 60_000

// 30 s while all is well, 30 s again after the first failure, then doubling up to 5 min.
export function nextHubDelay(failures: number): number {
  return Math.min(HUB_POLL_MS * 2 ** Math.max(0, failures - 1), HUB_MAX_POLL_MS)
}

// The `host` of a roof that the portal told about. No host of a web-admin has an empty name.
const FROM_PORTAL = ''

export type HostState = HostCache & { error: AdminError | null }

// Task names don't change, so they are asked once per site and code in an app session.
const taskNames = new Map<string, string>()
const superusers = new Map<string, boolean>()

// One site's card: module counts per host from the site's web-admin, read on its own, so a site that
// doesn't answer never holds up another. The last state stays (greyed, with its age), it is
// kept in localStorage between app starts.
export function createSiteCard(domain: string) {
  const key = domain.toLowerCase()
  const cached = loadHubCache()[key]
  const hosts = ref<HostState[]>((cached?.hosts ?? []).map((h) => ({ ...h, error: null })))
  // The portal part: what it said last, and why it can't say more now. It never counts as a problem
  // of the site's card as a whole (the module counts above are what the card is about).
  const observation = ref<ObservationCache | null>(cached?.observation ?? null)
  const portalError = ref<PortalError | null>(null)
  let portalDenied = false
  // What the telescope is doing, for an account without web-admin.
  const telescope = ref<(TelescopeStatus & { at: number }) | null>(null)
  // web-admin refused this account: not asked again until the refresh button, a new login or the next start.
  let adminDenied = false
  // The weather part, the same way: what it said last, and why it can't say more now. No login needed.
  const weather = ref<WeatherCache | null>(cached?.weather ?? null)
  const weatherError = ref<WeatherError | null>(null)
  // The roof modules of the hosts: what they said last. A host whose web-admin has no `state/` has none.
  const roofs = ref<RoofCache[]>(cached?.roofs ?? [])
  // The whole site: signed out, no access, no admin, or nothing answers.
  const error = ref<AdminError | null>(null)
  const loading = ref(true)
  const refreshing = ref(false)

  let failures = 0
  // Known from the cache, so a restart doesn't read `app/me/` again before the list is old.
  let hostsAt = cached?.hostsAt ?? 0
  // The refresh button asks a site that didn't answer for its capability again at once.
  let forceCheck = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let active = false
  let paused = false
  let running: Promise<void> | null = null
  // A sign-in or sign-out ends what is being read: it belongs to the login before, and its answers are dropped.
  let session = 0
  function endReads(): void {
    session++
    running = null
  }
  const reading = (): (() => boolean) => {
    const mine = session
    return () => mine === session
  }
  let listener: { remove: () => Promise<void> } | undefined

  const counts = computed<ModuleCounts | null>(() => {
    const known = hosts.value.filter((h) => h.counts)
    if (known.length === 0) return null
    return known.reduce<ModuleCounts>(
      (sum, h) => ({
        total: sum.total + (h.counts?.total ?? 0),
        running: sum.running + (h.counts?.running ?? 0),
        problems: sum.problems + (h.counts?.problems ?? 0),
        stopped: sum.stopped + (h.counts?.stopped ?? 0),
      }),
      { total: 0, running: 0, problems: 0, stopped: 0 },
    )
  })
  // When the oldest part of what is shown was read.
  const fetchedAt = computed<number | null>(() => {
    const times = hosts.value.filter((h) => h.counts && h.at !== null).map((h) => h.at as number)
    return times.length ? Math.min(...times) : null
  })
  // The last attempt didn't get everything: show what we have as old.
  const stale = computed(() => error.value !== null || hosts.value.some((h) => h.error !== null))

  function persist(): void {
    saveSiteCache(key, {
      ...(hostsAt > 0 ? { hostsAt } : {}),
      hosts: hosts.value.map(({ name, label, counts: c, problems, at }) => ({ name, label, counts: c, problems, at })),
      ...(observation.value ? { observation: observation.value } : {}),
      ...(weather.value ? { weather: weather.value } : {}),
      ...(roofs.value.length ? { roofs: roofs.value } : {}),
    })
  }

  const services = () => useSites().getSite(key).site?.services ?? []
  const adminListed = () => services().some((s) => s.type === 'admin' && s.api !== undefined)
  const portalApiRoot = (): string | null => {
    const api = services().find((s) => s.type === 'portal')?.api
    return api && mayReceiveToken(api) ? api : null
  }
  const hasPortal = computed(() => portalApiRoot() !== null)
  // The weather API is public: only the site file's own domain is accepted for it (siteInfo), no token goes there.
  const weatherApiRoot = (): string | null => weatherApiOf(useSites().getSite(key).site)
  const hasWeather = computed(() => weatherApiRoot() !== null)

  function setHosts(list: AdminHost[]): void {
    const old = new Map(hosts.value.map((h) => [h.name, h]))
    hosts.value = list.map((h) => ({
      name: h.name,
      label: h.label,
      counts: old.get(h.name)?.counts ?? null,
      problems: old.get(h.name)?.problems ?? [],
      at: old.get(h.name)?.at ?? null,
      error: old.get(h.name)?.error ?? null,
    }))
  }

  // No admin access is normal for an observer: no failure, and the rest of the card goes on.
  function denyAdmin(reason: AdminError): void {
    adminDenied = true
    setRefused(key, 'admin', true)
    hosts.value = []
    roofs.value = roofs.value.filter((r) => r.host === FROM_PORTAL)
    hostsAt = 0
    failures = 0
    error.value = reason
    persist()
  }

  async function loadAdmin(): Promise<void> {
    if (adminDenied) return
    const current = reading()
    // A site with only a portal has no module counts to read (an unknown site file is asked below).
    if (useSites().getSite(key).site && !adminListed()) return
    await checkAdmin(key, { force: forceCheck })
    if (!current()) return
    forceCheck = false
    const api = adminApi(key)
    if (!api) {
      error.value = { kind: 'unavailable' }
      failures++
      return
    }
    const readHosts = async (): Promise<AdminError | null> => {
      const me = await call(endpoint(api, paths.me), parseMe, { timeoutMs: REQUEST_TIMEOUT_MS })
      if (!me.ok) return me.error
      if (!current()) return null
      hostsAt = Date.now()
      setHosts(me.value.hosts)
      return null
    }
    if (hosts.value.length === 0) {
      const failed = await readHosts()
      if (!current()) return
      if (failed?.kind === 'forbidden') return denyAdmin(failed)
      if (failed) {
        error.value = failed
        failures++
        return
      }
    } else if (Date.now() - hostsAt > HOSTS_MAX_AGE_MS) {
      // In the background, the cached list is good enough for this round.
      hostsAt = Date.now()
      void readHosts().then((failed) => {
        if (failed && current()) hostsAt = 0
      })
    }

    const results = await Promise.all(
      hosts.value.map(async (host) => ({
        name: host.name,
        result: await call(endpoint(api, paths.statuses, host.name), parseStatuses, {
          timeoutMs: STATUSES_TIMEOUT_MS,
        }),
      })),
    )
    if (!current()) return
    const at = Date.now()
    const failed = results.filter((r) => !r.result.ok)
    hosts.value = hosts.value.map((h) => {
      const r = results.find((x) => x.name === h.name)
      if (!r) return h
      if (r.result.ok) {
        return { ...h, counts: countModules(r.result.value), problems: problemModules(r.result.value), at, error: null }
      }
      return { ...h, error: r.result.error }
    })
    if (failed.length > 0 && failed.length === results.length && results.length > 0) {
      // Every host failed alike: the site's problem (signed out, no access), not a host's.
      const first = failed[0]?.result
      if (first && !first.ok && first.error.kind === 'forbidden') return denyAdmin(first.error)
      error.value = first && !first.ok ? first.error : null
      failures++
    } else {
      error.value = null
      failures = failed.length > 0 ? failures + 1 : 0
      setRefused(key, 'admin', false)
    }
    // Signed out: what is in memory is old, and the cache was cleared on purpose.
    if (error.value?.kind !== 'signedOut') persist()
  }

  async function partOf(o: PortalObservation | null, api: string): Promise<ObservationPart | null> {
    if (!o) return null
    const known = taskNames.get(`${key}/${o.task}`)
    let name = known ?? null
    if (!name) {
      const result = await fetchTaskName(api, o.task)
      if (result.ok) {
        name = result.value
        taskNames.set(`${key}/${o.task}`, name)
      }
    }
    return { task: o.task, name, start: o.start, end: o.end }
  }

  async function loadPortal(): Promise<void> {
    const api = portalApiRoot()
    if (!api || portalDenied) return
    const current = reading()
    const result = await fetchCurrentAndNext(api, Date.now())
    if (!current()) return
    if (!result.ok) {
      portalError.value = result.error
      if (result.error === 'noAccess') portalDenied = true
      return
    }
    const [now, next] = await Promise.all([partOf(result.value.current, api), partOf(result.value.next, api)])
    if (!current()) return
    // Asked only when there is nothing to show: it words the empty answer.
    let superuser = superusers.get(key) ?? null
    if (superuser === null && !now && !next) {
      const me = await fetchIsSuperuser(api)
      if (!current()) return
      if (me.ok) {
        superuser = me.value
        superusers.set(key, me.value)
      }
    }
    portalError.value = null
    observation.value = { current: now, next, superuser, at: Date.now() }
    persist()
  }

  async function loadWeather(): Promise<void> {
    const api = weatherApiRoot()
    if (!api) return
    const current = reading()
    const result = await fetchWeather(api)
    if (!current()) return
    if (!result.ok) {
      weatherError.value = result.error
      return
    }
    weatherError.value = null
    weather.value = { ...result.value, at: Date.now() }
    persist()
  }

  // After the statuses, which give the host list. A roof that was known but is not in the answer (its module
  // is stopped, so it lists no interfaces) stays, without a state. A host that doesn't answer keeps its last.
  async function loadRoofs(): Promise<void> {
    const api = adminApi(key)
    if (!api || error.value) return
    const current = reading()
    const names = hosts.value.map((h) => h.name)
    const results = await Promise.all(names.map(async (host) => ({ host, result: await fetchRoofs(api, host) })))
    if (!current()) return
    const at = Date.now()
    let next = roofs.value.filter((r) => names.includes(r.host))
    for (const { host, result } of results) {
      if (!result.ok) {
        if (result.unsupported) next = next.filter((r) => r.host !== host)
        continue
      }
      const seen = new Set(result.value.map((r) => r.name))
      const gone = next.filter((r) => r.host === host && !seen.has(r.name)).map((r) => ({ ...r, motion: null, updated: null }))
      next = [...next.filter((r) => r.host !== host), ...result.value.map((r) => ({ ...r, host, at })), ...gone]
    }
    roofs.value = next
    persist()
  }

  // Without web-admin the portal tells about the roof, and whether the telescope is observing for someone else. A portal without
  // `status/` answers 404: then there is nothing to show, as before.
  const withoutAdmin = (): boolean => isRefused(key, 'admin') || !adminListed()
  async function loadStatus(): Promise<void> {
    const api = portalApiRoot()
    if (!api || portalDenied) return
    const current = reading()
    const result = await fetchStatus(api)
    if (!current() || !result.ok) return
    const at = Date.now()
    telescope.value = { ...result.value.telescope, at }
    if (result.value.roofs) {
      roofs.value = result.value.roofs.map((r) => ({ name: r.name, motion: motionOf(r.state), updated: null, host: FROM_PORTAL, at }))
    }
    persist()
  }

  async function loadOnce(): Promise<void> {
    refreshing.value = true
    // Each part on its own: a portal that doesn't answer doesn't hold up the module counts.
    const current = reading()
    await Promise.all([
      loadAdmin().then(async () => {
        if (!current()) return
        if (withoutAdmin()) return loadStatus().catch(() => {})
        telescope.value = null
        return loadRoofs().catch(() => {})
      }),
      loadPortal().catch(() => current() && (portalError.value = 'unavailable')),
      loadWeather().catch(() => current() && (weatherError.value = 'unavailable')),
    ])
  }

  // One read at a time.
  function refresh(): Promise<void> {
    const current = reading()
    running ??= loadOnce()
      .catch(() => {
        if (current()) failures++
      })
      .finally(() => {
        if (!current()) return
        loading.value = false
        refreshing.value = false
        running = null
      })
    return running
  }

  function schedule(): void {
    clearTimeout(timer)
    if (!active || paused) return
    // Signed out: asking again doesn't change that. Signing in starts it again.
    if (error.value?.kind === 'signedOut') return
    timer = setTimeout(() => void refresh().then(schedule), nextHubDelay(failures))
  }

  function start(): void {
    if (active) return
    active = true
    void refresh().then(schedule)
    void App.addListener('appStateChange', ({ isActive }) => {
      paused = !isActive
      if (paused) clearTimeout(timer)
      else void refresh().then(schedule)
    }).then((handle) => {
      if (active) listener = handle
      else void handle.remove()
    })
  }

  function stop(): void {
    active = false
    clearTimeout(timer)
    void listener?.remove()
    listener = undefined
  }

  // After a sign-out: nothing of the last user stays in memory.
  function forget(): void {
    endReads()
    loading.value = false
    refreshing.value = false
    hosts.value = []
    observation.value = null
    portalError.value = null
    telescope.value = null
    weather.value = null
    weatherError.value = null
    roofs.value = []
    failures = 0
    hostsAt = 0
    portalDenied = false
    adminDenied = false
  }

  // The refresh button.
  function refreshNow(): Promise<void> {
    failures = 0
    forceCheck = true
    portalDenied = false
    adminDenied = false
    clearTimeout(timer)
    return refresh().then(schedule)
  }

  watch(useKeycloak().status, (status, before) => {
    if (status !== 'signedIn') return
    const refused = error.value?.kind === 'signedOut' || portalError.value === 'signedOut'
    // A new login, maybe of another account. What is still being read was asked without it.
    if (before === 'signedOut') endReads()
    else if (!refused) return
    adminDenied = false
    portalDenied = false
    failures = 0
    if (active) void refresh().then(schedule)
  })

  let users = 0
  function acquire(): void {
    if (++users === 1) start()
  }
  function release(): void {
    if (users > 0 && --users === 0) stop()
  }

  return {
    domain: key,
    hosts,
    counts,
    fetchedAt,
    stale,
    error,
    observation,
    portalError,
    telescope,
    hasPortal,
    weather,
    weatherError,
    hasWeather,
    roofs,
    loading,
    refreshing,
    refresh: refreshNow,
    forget,
    acquire,
    release,
  }
}

export type SiteCard = ReturnType<typeof createSiteCard>

// One card per site for the whole app session, so leaving the hub and coming back keeps its state.
const cards = new Map<string, SiteCard>()

// A sign-out clears the cache in localStorage; the cards and the per-user caches follow.
onHubCacheCleared(() => {
  cards.forEach((card) => card.forget())
  taskNames.clear()
  superusers.clear()
})

// A removed site: its card (the hub lets go of it when the site leaves the list) and its cache entry.
export function dropSiteCard(domain: string): void {
  const key = domain.toLowerCase()
  cards.get(key)?.forget()
  cards.delete(key)
  removeSiteCache(key)
  forgetAccess(key)
}

export function useSiteCard(domain: string): SiteCard {
  const key = domain.toLowerCase()
  let card = cards.get(key)
  if (!card) {
    card = createSiteCard(key)
    cards.set(key, card)
  }
  return card
}

// For tests.
export function resetSiteCards(): void {
  cards.forEach((card) => card.release())
  cards.clear()
  taskNames.clear()
  superusers.clear()
}

// The cards of the hub screen. They poll while the screen is shown.
export function useHub() {
  const { sites } = useHubSites()
  const { getSite } = useSites()
  const list = computed(() => sites.value.map((domain) => ({ card: useSiteCard(domain), site: getSite(domain).site })))

  const held = new Set<SiteCard>()
  function sync(): void {
    const wanted = new Set(list.value.map((entry) => entry.card))
    for (const card of held) {
      if (!wanted.has(card)) {
        card.release()
        held.delete(card)
      }
    }
    for (const card of wanted) {
      if (!held.has(card)) {
        card.acquire()
        held.add(card)
      }
    }
  }
  let mounted = false
  onMounted(() => {
    mounted = true
    sync()
  })
  // Site files arrive after the first render, so the list can fill up later.
  watch(list, () => mounted && sync())
  onUnmounted(() => {
    mounted = false
    held.forEach((card) => card.release())
    held.clear()
  })

  const refreshAll = (): Promise<void[]> => Promise.all(list.value.map((entry) => entry.card.refresh()))
  return { list, refreshAll }
}

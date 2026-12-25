import type { ModuleCounts, ProblemModule } from '@/features/admin/format'
import type { RoofReading } from '@/features/hub/roofApi'
import type { WeatherReading } from '@/features/hub/weatherApi'

// What the hub showed last, per site, so the cards have something to show at once and a site that
// doesn't answer keeps its last state (with its age). Holds data that needs a login to read, so it is
// cleared when the user signs out. No tokens, no secrets.
const KEY = 'pyobs_hub_cache'

export type HostCache = {
  name: string
  label: string
  counts: ModuleCounts | null
  // The modules behind counts.problems (empty without counts).
  problems: ProblemModule[]
  at: number | null
}
// What the portal said last: the running and the next observation, with the task name when it was
// known. `superuser` decides how an empty answer is worded (null: not known yet).
export type ObservationPart = { task: string; name: string | null; start: number; end: number }
export type ObservationCache = {
  current: ObservationPart | null
  next: ObservationPart | null
  superuser: boolean | null
  at: number
}
// What the weather API said last, and when it was asked.
export type WeatherCache = WeatherReading & { at: number }
// What the roof modules of one host said last (`at`: when it was asked).
export type RoofCache = RoofReading & { host: string; at: number }
// `hostsAt` is when the host list (not the counts) was read from the site, so that a restart doesn't read it again at once.
export type SiteCache = { hosts: HostCache[]; hostsAt?: number; observation?: ObservationCache; weather?: WeatherCache; roofs?: RoofCache[] }
export type HubCache = Record<string, SiteCache>

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null
}

function parseCounts(value: unknown): ModuleCounts | null {
  if (!isObject(value)) return null
  const total = count(value.total)
  const running = count(value.running)
  const problems = count(value.problems)
  const stopped = count(value.stopped)
  return total === null || running === null || problems === null || stopped === null
    ? null
    : { total, running, problems, stopped }
}

const PROBLEM_STATUSES = ['failed', 'unknown', 'restarting']

function parseProblems(value: unknown): ProblemModule[] {
  if (!Array.isArray(value)) return []
  const out: ProblemModule[] = []
  for (const p of value) {
    if (isObject(p) && typeof p.name === 'string' && PROBLEM_STATUSES.includes(p.status as string)) {
      out.push({ name: p.name, status: p.status as ProblemModule['status'] })
    }
  }
  return out
}

function parseHost(value: unknown): HostCache | null {
  if (!isObject(value) || typeof value.name !== 'string' || typeof value.label !== 'string') return null
  const counts = parseCounts(value.counts)
  const at = typeof value.at === 'number' && Number.isFinite(value.at) ? value.at : null
  // A host with counts needs a time, otherwise the card can't say how old they are.
  const valid = counts !== null && at !== null
  return {
    name: value.name,
    label: value.label,
    counts: valid ? counts : null,
    problems: valid ? parseProblems(value.problems) : [],
    at: valid ? at : null,
  }
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function parsePart(value: unknown): ObservationPart | null {
  if (!isObject(value) || typeof value.task !== 'string' || !value.task) return null
  const start = finite(value.start)
  const end = finite(value.end)
  if (start === null || end === null) return null
  return { task: value.task, name: typeof value.name === 'string' && value.name ? value.name : null, start, end }
}

function parseObservation(value: unknown): ObservationCache | undefined {
  if (!isObject(value)) return undefined
  const at = finite(value.at)
  const current = value.current === null ? null : parsePart(value.current)
  const next = value.next === null ? null : parsePart(value.next)
  // null is "no such observation"; a part that is there but doesn't parse drops the whole entry.
  if (at === null || (value.current !== null && current === null) || (value.next !== null && next === null)) {
    return undefined
  }
  return { current, next, superuser: typeof value.superuser === 'boolean' ? value.superuser : null, at }
}

function parseWeather(value: unknown): WeatherCache | undefined {
  if (!isObject(value)) return undefined
  const at = finite(value.at)
  const time = value.time === null ? null : finite(value.time)
  const good = value.good === null || typeof value.good === 'boolean' ? value.good : undefined
  if (at === null || good === undefined || (value.time !== null && time === null) || !Array.isArray(value.bad)) {
    return undefined
  }
  return { good, bad: value.bad.filter((c): c is string => typeof c === 'string'), ...(value.noData === true ? { noData: true as const } : {}), time, at }
}

function parseRoofCache(value: unknown): RoofCache[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: RoofCache[] = []
  for (const r of value) {
    if (!isObject(r)) return undefined
    const at = finite(r.at)
    const updated = r.updated === null ? null : finite(r.updated)
    if (typeof r.host !== 'string' || typeof r.name !== 'string' || at === null) return undefined
    if ((r.updated !== null && updated === null) || (r.motion !== null && typeof r.motion !== 'string')) return undefined
    out.push({ host: r.host, name: r.name, motion: r.motion, updated, at })
  }
  return out
}

function parseSite(value: unknown): SiteCache | null {
  if (!isObject(value) || !Array.isArray(value.hosts)) return null
  const hosts = value.hosts.map(parseHost)
  if (!hosts.every((h): h is HostCache => h !== null)) return null
  // The observation and weather parts are optional and dropped alone when they don't fit.
  const observation = value.observation === undefined ? undefined : parseObservation(value.observation)
  const weather = value.weather === undefined ? undefined : parseWeather(value.weather)
  const roofs = value.roofs === undefined ? undefined : parseRoofCache(value.roofs)
  const hostsAt = finite(value.hostsAt)
  return {
    hosts,
    ...(hostsAt !== null && hostsAt > 0 ? { hostsAt } : {}),
    ...(observation ? { observation } : {}),
    ...(weather ? { weather } : {}),
    ...(roofs && roofs.length ? { roofs } : {}),
  }
}

// What can't be read is dropped, not shown.
export function loadHubCache(): HubCache {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (!isObject(raw)) return {}
    const cache: HubCache = {}
    for (const [domain, site] of Object.entries(raw)) {
      const parsed = parseSite(site)
      if (parsed) cache[domain] = parsed
    }
    return cache
  } catch {
    return {}
  }
}

export function saveSiteCache(domain: string, site: SiteCache): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...loadHubCache(), [domain.toLowerCase()]: site }))
  } catch {
    // A full or blocked storage only means the next start has no cached cards.
  }
}

// A removed site takes its cached state with it.
export function removeSiteCache(domain: string): void {
  try {
    const cache = loadHubCache()
    delete cache[domain.toLowerCase()]
    localStorage.setItem(KEY, JSON.stringify(cache))
  } catch {
    // nothing to remove
  }
}

// What holds the same data in memory (the site cards) registers here, so that one clear empties both.
const clearedListeners = new Set<() => void>()

export function onHubCacheCleared(listener: () => void): void {
  clearedListeners.add(listener)
}

export function clearHubCache(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // nothing to clear
  }
  clearedListeners.forEach((listener) => listener())
}

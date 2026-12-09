import type { ModuleCounts } from '@/features/admin/format'

// What the hub showed last, per site, so the cards have something to show at once and a site that
// doesn't answer keeps its last state (with its age). Holds data that needs a login to read, so it is
// cleared when the user signs out. No tokens, no secrets.
const KEY = 'pyobs_hub_cache'

export type HostCache = { name: string; label: string; counts: ModuleCounts | null; at: number | null }
export type SiteCache = { hosts: HostCache[] }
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

function parseHost(value: unknown): HostCache | null {
  if (!isObject(value) || typeof value.name !== 'string' || typeof value.label !== 'string') return null
  const counts = parseCounts(value.counts)
  const at = typeof value.at === 'number' && Number.isFinite(value.at) ? value.at : null
  // A host with counts needs a time, otherwise the card can't say how old they are.
  return { name: value.name, label: value.label, counts: counts && at !== null ? counts : null, at: counts ? at : null }
}

function parseSite(value: unknown): SiteCache | null {
  if (!isObject(value) || !Array.isArray(value.hosts)) return null
  const hosts = value.hosts.map(parseHost)
  return hosts.every((h): h is HostCache => h !== null) ? { hosts } : null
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

export function clearHubCache(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // nothing to clear
  }
}

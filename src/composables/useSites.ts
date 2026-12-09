import { ref } from 'vue'
import { fetchSiteInfo, parseSiteInfo, type ParsedSite } from '@/utils/siteInfo'

// Cache of the sites' pyobs.json, keyed by domain: a site is the same for every XMPP login on it.
// The file is stored as received and checked again on every read.
const SITES_KEY = 'pyobs_sites'

function load(): Record<string, unknown> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(SITES_KEY) ?? '{}')
    return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

const store = ref<Record<string, unknown>>(load())
const running = new Map<string, Promise<void>>()
// Domains asked since the app started.
const asked = new Set<string>()
// When each domain was last answered by its server (this app session), for refreshStale.
const refreshedAt = new Map<string, number>()
// A cached site file is asked for again after this long, when something is about to use it (hub, resume).
export const SITE_MAX_AGE_MS = 60 * 60_000

function persist(next: Record<string, unknown>): void {
  store.value = next
  localStorage.setItem(SITES_KEY, JSON.stringify(next))
}

function getSite(domain: string): ParsedSite {
  const key = domain.toLowerCase()
  return key in store.value ? parseSiteInfo(store.value[key], key) : { warnings: [] }
}

function refreshSite(domain: string): Promise<void> {
  const key = domain.toLowerCase()
  if (!key) return Promise.resolve()
  let request = running.get(key)
  if (!request) {
    asked.add(key)
    request = fetchSiteInfo(key)
      .then((result) => {
        if (result.kind === 'file') persist({ ...store.value, [key]: result.raw })
        else if (result.kind === 'none' && key in store.value) {
          const next = { ...store.value }
          delete next[key]
          persist(next)
        }
        // Only an answer counts as read: a server that was not reached is asked again by the next refreshStale.
        if (result.kind === 'file' || result.kind === 'none') refreshedAt.set(key, Date.now())
      })
      .finally(() => running.delete(key))
    running.set(key, request)
  }
  return request
}

// Asks again only if the file was not read in this session, or not within `maxAgeMs`. A server that did not
// answer does not count as read, so the next call tries again.
function refreshStale(domain: string, maxAgeMs = SITE_MAX_AGE_MS): Promise<void> {
  const key = domain.toLowerCase()
  const at = refreshedAt.get(key)
  return at !== undefined && Date.now() - at < maxAgeMs ? Promise.resolve() : refreshSite(key)
}

// Before connecting: only wait if there is nothing cached and the domain wasn't asked yet.
function ensureSite(domain: string): Promise<void> {
  const key = domain.toLowerCase()
  if (key in store.value) return Promise.resolve()
  return running.get(key) ?? (asked.has(key) ? Promise.resolve() : refreshSite(key))
}

export function useSites() {
  return { getSite, refreshSite, refreshStale, ensureSite, sites: store }
}

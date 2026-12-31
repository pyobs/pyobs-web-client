import { computed, readonly, ref } from 'vue'
import { Strophe } from 'strophe.js'

// Sites and XMPP logins (specs/design/xmpp-login-and-sites.md, option A). A site is a domain this
// user follows: the hub, the widgets, the site refresh and the admin entry only need that. An XMPP
// login is a saved JID attached to its domain, and optional: a site without one is a full site.
// Never holds secrets. Passwords, server and VFS settings stay in their own per-JID or per-domain
// stores; everything else about a site (name, services) comes from its site file (useSites.ts).
export type Site = {
  domain: string
  label?: string
  // Reserved for a per-site "include in the hub" switch; nothing reads it as false yet except the hub list.
  hub?: boolean
}

export type XmppLogin = { jid: string; label?: string }

const SITES_KEY = 'pyobs_site_list'
const LOGINS_KEY = 'pyobs_xmpp_logins'
const ACTIVE_KEY = 'pyobs_active_site'
// The lists of 0.19.0. Migrated once, then kept up to date for one release, so that a downgrade
// still finds the saved logins and sites (remove in 0.21, design question 11).
const OLD_PROFILES_KEY = 'pyobs_profiles'
const OLD_LOGINS_KEY = 'pyobs_recent_logins'
const OLD_ACTIVE_KEY = 'pyobs_active_profile'

type OldProfile = {
  id: string
  label?: string
  domain: string
  xmpp?: { jid: string }
  services: Record<string, boolean>
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readList(key: string): unknown[] | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    return Array.isArray(raw) ? raw : null
  } catch {
    return null
  }
}

function labelOf(value: Record<string, unknown>): { label?: string } {
  return typeof value.label === 'string' && value.label ? { label: value.label } : {}
}

export function domainOf(jid: string): string {
  return ((jid ? Strophe.getDomainFromJid(jid) : null) ?? '').toLowerCase()
}

// What was typed as a login: on a known site the username is enough. With an "@" it is a full JID, which may be on another domain.
export function fullJid(typed: string, site: string): string {
  const name = typed.trim()
  return name && site && !name.includes('@') ? `${name}@${site}` : name
}

function parseSite(value: unknown): Site | null {
  if (!isObject(value) || typeof value.domain !== 'string' || !value.domain) return null
  return {
    domain: value.domain.toLowerCase(),
    ...labelOf(value),
    ...(typeof value.hub === 'boolean' ? { hub: value.hub } : {}),
  }
}

function parseLogin(value: unknown): XmppLogin | null {
  if (!isObject(value) || typeof value.jid !== 'string' || !value.jid) return null
  return { jid: value.jid, ...labelOf(value) }
}

function parseOldProfile(value: unknown): OldProfile | null {
  if (!isObject(value) || typeof value.id !== 'string' || typeof value.domain !== 'string') return null
  const xmpp = isObject(value.xmpp) && typeof value.xmpp.jid === 'string' ? { jid: value.xmpp.jid } : undefined
  return {
    id: value.id,
    ...labelOf(value),
    domain: value.domain,
    ...(xmpp ? { xmpp } : {}),
    services: isObject(value.services) ? (value.services as Record<string, boolean>) : {},
  }
}

// The oldest format of the old login list stored a plain JID string per entry.
function parseOldLogin(value: unknown): XmppLogin | null {
  if (typeof value === 'string') return value ? { jid: value } : null
  return parseLogin(value)
}

function uniqueBy<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    const k = key(item)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

type State = { sites: Site[]; logins: XmppLogin[]; active: string }

// A login whose domain has no site gets one, at the end of the list (nothing is dropped).
function repaired(state: State): State {
  const known = new Set(state.sites.map((s) => s.domain))
  const missing = uniqueBy(state.logins.map((l) => domainOf(l.jid)).filter((d) => d && !known.has(d)), (d) => d)
  return { ...state, sites: [...state.sites, ...missing.map((domain) => ({ domain }))] }
}

// From the old lists. A site label is only taken over from a profile when the domain has exactly
// one profile; with several, the site name from the site file shows (design question 2).
function migrateOld(): State {
  const profiles = (readList(OLD_PROFILES_KEY) ?? []).map(parseOldProfile).filter((p): p is OldProfile => p !== null)
  let state: State
  if (profiles.length) {
    const perDomain = new Map<string, OldProfile[]>()
    for (const p of profiles) {
      const domain = p.domain.toLowerCase()
      perDomain.set(domain, [...(perDomain.get(domain) ?? []), p])
    }
    const sites: Site[] = [...perDomain.entries()].map(([domain, list]) => ({
      domain,
      ...(list.length === 1 && list[0]!.label ? { label: list[0]!.label } : {}),
    }))
    const logins = uniqueBy(
      profiles.flatMap((p) => (p.xmpp ? [{ jid: p.xmpp.jid, ...(p.label ? { label: p.label } : {}) }] : [])),
      (l) => l.jid,
    )
    const activeId = localStorage.getItem(OLD_ACTIVE_KEY) ?? ''
    const active = profiles.find((p) => p.id === activeId)?.domain.toLowerCase() ?? ''
    state = { sites, logins, active }
  } else {
    const logins = uniqueBy(
      (readList(OLD_LOGINS_KEY) ?? []).map(parseOldLogin).filter((l): l is XmppLogin => l !== null),
      (l) => l.jid,
    )
    const domains = uniqueBy(logins.map((l) => domainOf(l.jid)).filter(Boolean), (d) => d)
    const sites: Site[] = domains.map((domain) => {
      const onDomain = logins.filter((l) => domainOf(l.jid) === domain)
      return { domain, ...(onDomain.length === 1 && onDomain[0]!.label ? { label: onDomain[0]!.label } : {}) }
    })
    state = { sites, logins, active: '' }
  }
  return repaired(state)
}

function load(): State {
  const sites = readList(SITES_KEY)
  const logins = readList(LOGINS_KEY)
  if (sites || logins) {
    const state: State = {
      sites: uniqueBy((sites ?? []).map(parseSite).filter((s): s is Site => s !== null), (s) => s.domain),
      logins: uniqueBy((logins ?? []).map(parseLogin).filter((l): l is XmppLogin => l !== null), (l) => l.jid),
      active: (localStorage.getItem(ACTIVE_KEY) ?? '').toLowerCase(),
    }
    return repaired(state)
  }
  const migrated = migrateOld()
  if (migrated.sites.length || migrated.logins.length) write(migrated)
  return migrated
}

// What 0.19.0 reads: one profile per login, one XMPP-less profile per site without a login, the old
// login list and the active profile. Ids are stable, derived from the JID or the domain.
function writeOld({ sites, logins, active }: State): void {
  const profiles: OldProfile[] = [
    ...logins.map((l) => ({
      id: `login:${l.jid}`,
      ...(l.label ? { label: l.label } : {}),
      domain: domainOf(l.jid),
      xmpp: { jid: l.jid },
      services: {},
    })),
    ...sites
      .filter((s) => !logins.some((l) => domainOf(l.jid) === s.domain))
      .map((s) => ({ id: `site:${s.domain}`, ...(s.label ? { label: s.label } : {}), domain: s.domain, services: {} })),
  ]
  localStorage.setItem(OLD_PROFILES_KEY, JSON.stringify(profiles))
  localStorage.setItem(
    OLD_LOGINS_KEY,
    JSON.stringify(logins.map((l) => ({ jid: l.jid, ...(l.label ? { label: l.label } : {}) }))),
  )
  const activeProfile = profiles.find((p) => p.domain === active)
  if (activeProfile) localStorage.setItem(OLD_ACTIVE_KEY, activeProfile.id)
  else localStorage.removeItem(OLD_ACTIVE_KEY)
}

function write(state: State): void {
  localStorage.setItem(SITES_KEY, JSON.stringify(state.sites))
  localStorage.setItem(LOGINS_KEY, JSON.stringify(state.logins))
  localStorage.setItem(ACTIVE_KEY, state.active)
  writeOld(state)
}

const initial = load()
// Most recently used first.
const sites = ref<Site[]>(initial.sites)
const logins = ref<XmppLogin[]>(initial.logins)
const activeDomain = ref(initial.active)

const activeSite = computed(() => sites.value.find((s) => s.domain === activeDomain.value))

function persist(next: Partial<State>): void {
  if (next.sites) sites.value = next.sites
  if (next.logins) logins.value = next.logins
  if (next.active !== undefined) activeDomain.value = next.active
  write({ sites: sites.value, logins: logins.value, active: activeDomain.value })
}

function findSite(domain: string): Site | undefined {
  const d = domain.toLowerCase()
  return sites.value.find((s) => s.domain === d)
}

function findLogin(jid: string): XmppLogin | undefined {
  return logins.value.find((l) => l.jid === jid)
}

function loginsOf(domain: string): XmppLogin[] {
  const d = domain.toLowerCase()
  return logins.value.filter((l) => domainOf(l.jid) === d)
}

// Adds the site, or moves the existing one to the front. An existing label is kept unless a new
// one is given.
function addSite(domain: string, label?: string): Site {
  const d = domain.trim().toLowerCase()
  const existing = findSite(d)
  const site: Site = existing ? { ...existing, ...(label ? { label } : {}) } : { domain: d, ...(label ? { label } : {}) }
  persist({ sites: [site, ...sites.value.filter((s) => s.domain !== d)] })
  return site
}

// Adds the login (and its site, if missing), or moves the existing one to the front. An existing
// label is kept unless a new one is given. The site's own label is not touched.
function addLogin(jid: string, label?: string): XmppLogin {
  const existing = findLogin(jid)
  const login: XmppLogin = existing ? { ...existing, ...(label ? { label } : {}) } : { jid, ...(label ? { label } : {}) }
  const domain = domainOf(jid)
  const nextSites = domain && !findSite(domain) ? [...sites.value, { domain }] : sites.value
  persist({ logins: [login, ...logins.value.filter((l) => l.jid !== jid)], sites: nextSites })
  return login
}

// After a successful XMPP login: the login and its site move to the front and the site is active.
function activateLogin(jid: string): void {
  addLogin(jid)
  const domain = domainOf(jid)
  const site = findSite(domain)
  persist({
    sites: site ? [site, ...sites.value.filter((s) => s.domain !== domain)] : sites.value,
    active: domain,
  })
}

function setActiveSite(domain: string): void {
  persist({ active: domain.toLowerCase() })
}

function setSiteLabel(domain: string, label: string | undefined): void {
  const d = domain.toLowerCase()
  persist({
    sites: sites.value.map((s) => {
      if (s.domain !== d) return s
      const { label: _old, ...rest } = s
      return { ...rest, ...(label ? { label } : {}) }
    }),
  })
}

function setLoginLabel(jid: string, label: string | undefined): void {
  persist({
    logins: logins.value.map((l) => {
      if (l.jid !== jid) return l
      const { label: _old, ...rest } = l
      return { ...rest, ...(label ? { label } : {}) }
    }),
  })
}

// The site and all its logins.
function removeSite(domain: string): void {
  const d = domain.toLowerCase()
  persist({
    sites: sites.value.filter((s) => s.domain !== d),
    logins: logins.value.filter((l) => domainOf(l.jid) !== d),
    active: activeDomain.value === d ? '' : activeDomain.value,
  })
}

// Only the login; the site stays (design question 3).
function removeLogin(jid: string): void {
  persist({ logins: logins.value.filter((l) => l.jid !== jid) })
}

export function useSiteList() {
  return {
    sites: readonly(sites),
    logins: readonly(logins),
    activeSite,
    findSite,
    findLogin,
    loginsOf,
    addSite,
    addLogin,
    activateLogin,
    setActiveSite,
    setSiteLabel,
    setLoginLabel,
    removeSite,
    removeLogin,
  }
}

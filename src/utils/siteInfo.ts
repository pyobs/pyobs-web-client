import { fetchJsonFile, type FileFetch } from '@/utils/fetchFile'
import { pinnedIssuer } from '@/utils/keycloakConfig'
import { isValidIssuer } from '@/utils/loginServer'
import { isLocalDomain, localStackPort } from '@/utils/localStack'

// Site discovery: https://<domain>/.well-known/pyobs.json, format version 1. See
// specs/design/integrated-site-services.md, "Discovery".
//
// The file decides where the app sends passwords, so: HTTPS and WSS only, and every service URL has
// to be on the site's own domain or below it. Its `keycloak` block only proposes a login server, which
// the user has to confirm; where tokens go is never decided here (utils/loginServer.ts).
// One exception: an `archive` or a `pipeline` is often shared by several sites, so it may be on any https address. It is only
// asked if the login server lists its domain (utils/sharedService.ts).

// `name` and `interval` (seconds) are for webcams, a site can have several. `site` is for a shared service: the SITEID in
// the FITS headers of this site. `login` is for an `image` or a `vfs` service: it wants the login token.
// `root` is for a `vfs` service: the name of the root in the VFS of the modules whose files are at `url`. `reservations` is for a `portal`
// that has them switched on.
export type SiteService = { type: string; url: string; api?: string; schema?: string; name?: string; interval?: number; site?: string; login?: true; root?: string; reservations?: true }

const SHARED_TYPES = ['archive', 'pipeline']

export type SiteLocation = { latitude: number; longitude: number; timezone: string }

export type SiteInfo = {
  name?: string
  // A square image, loaded without a login.
  logo?: string
  location?: SiteLocation
  xmpp?: { websocket?: string }
  keycloak?: { issuer: string; clientId?: string; audience?: string }
  services: SiteService[]
}

// No site: the file can't be used at all, the warnings say why.
export type ParsedSite = { site?: SiteInfo; warnings: string[] }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined
}

function knownTimezone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

function parseLocation(value: unknown): SiteLocation | undefined {
  if (!isObject(value)) return undefined
  const { latitude, longitude, timezone } = value
  const valid =
    typeof latitude === 'number' &&
    latitude >= -90 &&
    latitude <= 90 &&
    typeof longitude === 'number' &&
    longitude >= -180 &&
    longitude <= 180 &&
    typeof timezone === 'string' &&
    knownTimezone(timezone)
  return valid ? { latitude, longitude, timezone } : undefined
}

function onDomain(value: unknown, protocol: 'https:' | 'wss:', domain: string): string | undefined {
  const raw = text(value)
  if (!raw) return undefined
  try {
    const url = new URL(raw)
    const own = url.hostname === domain || url.hostname.endsWith(`.${domain}`)
    // A development build with a local stack: plain http on this machine (any port).
    const local = protocol === 'https:' && url.protocol === 'http:' && isLocalDomain(domain)
    return (url.protocol === protocol || local) && own ? raw : undefined
  } catch {
    return undefined
  }
}

function anyHttps(value: unknown): string | undefined {
  const raw = text(value)
  try {
    return raw && new URL(raw).protocol === 'https:' ? raw : undefined
  } catch {
    return undefined
  }
}

export function parseSiteInfo(
  raw: unknown,
  domain: string,
  onlyIssuer: string = pinnedIssuer,
): ParsedSite {
  if (!isObject(raw)) return { warnings: ['The site file is not valid.'] }
  if (raw.version !== 1) return { warnings: ['The site file has a format this app does not know.'] }

  const host = domain.toLowerCase()
  const warnings: string[] = []
  const site: SiteInfo = { services: [] }

  const name = text(raw.name)
  if (name) site.name = name

  if (raw.logo !== undefined) {
    const logo = onDomain(raw.logo, 'https:', host)
    if (logo) site.logo = logo
    else warnings.push('Ignored the logo: not an https URL on this domain.')
  }

  if (raw.location !== undefined) {
    const location = parseLocation(raw.location)
    if (location) site.location = location
    else warnings.push('Ignored the site location: needs latitude, longitude and a known time zone.')
  }

  if (isObject(raw.xmpp) && raw.xmpp.websocket !== undefined) {
    const websocket = onDomain(raw.xmpp.websocket, 'wss:', host)
    if (websocket) site.xmpp = { websocket }
    else warnings.push('Ignored the XMPP address: not a wss URL on this domain.')
  }

  if (isObject(raw.keycloak)) {
    const issuer = text(raw.keycloak.issuer)
    const clientId = text(raw.keycloak.client_id)
    const audience = text(raw.keycloak.audience)
    if (!issuer || !isValidIssuer(issuer)) warnings.push('Ignored the login server: not an https URL.')
    else if (onlyIssuer && issuer !== onlyIssuer) warnings.push('Ignored the login server: not the one this build is pinned to.')
    else site.keycloak = { issuer, ...(clientId ? { clientId } : {}), ...(audience ? { audience } : {}) }
  }

  for (const entry of Array.isArray(raw.services) ? raw.services : []) {
    if (!isObject(entry)) continue
    const type = text(entry.type)
    if (!type) continue
    const shared = SHARED_TYPES.includes(type)
    const address = (value: unknown) => onDomain(value, 'https:', host) ?? (shared ? anyHttps(value) : undefined)
    const url = address(entry.url)
    if (!url) {
      warnings.push(`Ignored the service "${type}": not an https URL on this domain.`)
      continue
    }
    const api = address(entry.api)
    const schema = onDomain(entry.schema, 'https:', host)
    const label = text(entry.name)
    const siteId = shared ? text(entry.site) : undefined
    const login = ['image', 'vfs'].includes(type) && entry.login === true
    const root = type === 'vfs' ? text(entry.root) : undefined
    if (type === 'vfs' && (!root || root.includes('/'))) {
      warnings.push('Ignored a service "vfs": needs the name of a root.')
      continue
    }
    const reservations = type === 'portal' && entry.reservations === true
    const interval = typeof entry.interval === 'number' && Number.isFinite(entry.interval) && entry.interval > 0 ? entry.interval : undefined
    site.services.push({
      type, url, ...(api ? { api } : {}), ...(schema ? { schema } : {}), ...(label ? { name: label } : {}), ...(interval ? { interval } : {}), ...(siteId ? { site: siteId } : {}),
      ...(login ? { login } : {}), ...(root ? { root } : {}), ...(reservations ? { reservations } : {}),
    })
  }

  return { site, warnings }
}

export type SiteFetch = FileFetch

function isHostname(domain: string): boolean {
  try {
    return new URL(`https://${domain}`).host === domain.toLowerCase()
  } catch {
    return false
  }
}

export function fetchSiteInfo(domain: string): Promise<SiteFetch> {
  if (!isHostname(domain)) return Promise.resolve({ kind: 'none' })
  return fetchJsonFile(
    isLocalDomain(domain) ? `http://${domain}:${localStackPort}/.well-known/pyobs.json` : `https://${domain}/.well-known/pyobs.json`,
  )
}

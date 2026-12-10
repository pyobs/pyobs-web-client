import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { keycloakClientId, pinnedIssuer } from '@/utils/keycloakConfig'
import { isLocalDomain, localStackPort } from '@/utils/localStack'

// Site discovery: https://<domain>/.well-known/pyobs.json, format version 1. See
// specs/design/integrated-site-services.md, "Discovery".
//
// The file decides where the app sends passwords and tokens, so: HTTPS and WSS only, every URL has
// to be on the site's own domain or below it, and only our own Keycloak issuer is accepted.

export type SiteService = { type: string; url: string; api?: string; schema?: string }

export type SiteLocation = { latitude: number; longitude: number; timezone: string }

export type SiteInfo = {
  name?: string
  location?: SiteLocation
  xmpp?: { websocket?: string }
  keycloak?: { issuer: string; clientId: string; audience?: string }
  services: SiteService[]
}

// No site: the file can't be used at all, the warnings say why.
export type ParsedSite = { site?: SiteInfo; warnings: string[] }

export { pinnedIssuer }

const TIMEOUT_MS = 4000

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

export function parseSiteInfo(
  raw: unknown,
  domain: string,
  issuer: string = pinnedIssuer,
  trustedClientId: string = keycloakClientId,
): ParsedSite {
  if (!isObject(raw)) return { warnings: ['The site file is not valid.'] }
  if (raw.version !== 1) return { warnings: ['The site file has a format this app does not know.'] }

  const host = domain.toLowerCase()
  const warnings: string[] = []
  const site: SiteInfo = { services: [] }

  const name = text(raw.name)
  if (name) site.name = name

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
    const fileIssuer = text(raw.keycloak.issuer)
    const clientId = text(raw.keycloak.client_id)
    const audience = text(raw.keycloak.audience)
    if (fileIssuer !== issuer) warnings.push('Ignored the login server: not the one this app trusts.')
    // One app client for all sites, a file can't make the app log in with another one.
    else if (clientId && clientId !== trustedClientId) warnings.push('Ignored the login client: not the one this app uses.')
    else if (clientId) site.keycloak = { issuer, clientId, ...(audience ? { audience } : {}) }
  }

  for (const entry of Array.isArray(raw.services) ? raw.services : []) {
    if (!isObject(entry)) continue
    const type = text(entry.type)
    if (!type) continue
    const url = onDomain(entry.url, 'https:', host)
    if (!url) {
      warnings.push(`Ignored the service "${type}": not an https URL on this domain.`)
      continue
    }
    const api = onDomain(entry.api, 'https:', host)
    const schema = onDomain(entry.schema, 'https:', host)
    site.services.push({ type, url, ...(api ? { api } : {}), ...(schema ? { schema } : {}) })
  }

  return { site, warnings }
}

// 'none': the server answered and has no file. 'unreachable': no usable answer, so a cached copy
// stays valid. On the web, a 404 without CORS headers also ends up as 'unreachable'.
export type SiteFetch = { kind: 'file'; raw: unknown } | { kind: 'none' } | { kind: 'unreachable' }

function isHostname(domain: string): boolean {
  try {
    return new URL(`https://${domain}`).host === domain.toLowerCase()
  } catch {
    return false
  }
}

async function get(url: string): Promise<{ status: number; url: string; body: unknown }> {
  // The phone goes through CapacitorHttp, which doesn't need CORS.
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({ url, connectTimeout: TIMEOUT_MS, readTimeout: TIMEOUT_MS })
    return { status: res.status, url: res.url, body: res.data }
  }
  const res = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS) })
  return { status: res.status, url: res.url || url, body: res.ok ? await res.text() : '' }
}

export async function fetchSiteInfo(domain: string): Promise<SiteFetch> {
  if (!isHostname(domain)) return { kind: 'none' }
  try {
    const local = isLocalDomain(domain)
    const res = await get(local ? `http://${domain}:${localStackPort}/.well-known/pyobs.json` : `https://${domain}/.well-known/pyobs.json`)
    if (res.status === 404 || res.status === 410) return { kind: 'none' }
    // A redirect to plain http is not followed up on.
    if (res.status !== 200 || !res.url.startsWith(local ? 'http:' : 'https:')) return { kind: 'unreachable' }
    if (typeof res.body !== 'string') return { kind: 'file', raw: res.body }
    try {
      return { kind: 'file', raw: JSON.parse(res.body) as unknown }
    } catch {
      // e.g. a web app answering every path with its index.html
      return { kind: 'none' }
    }
  } catch {
    return { kind: 'unreachable' }
  }
}

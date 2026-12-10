import { fetchJsonFile, type FileFetch } from '@/utils/fetchFile'
import { isLocalDomain, localStackPort } from '@/utils/localStack'
import { clientIdOverride } from '@/utils/keycloakConfig'

// The login server's own pyobs.json, on the host of the issuer: which client the app logs in with, and
// which domains may receive the tokens. See specs/plans/2026-12-10-login-server-from-site-file.md.
//
// A site's file only proposes a login server. Where tokens go is decided here, by a file on the host
// that issues them: whoever controls that host controls the tokens anyway.

export type LoginServer = { issuer: string; clientId: string; name?: string; tokenDomains: string[] }

export type ParsedLoginServer = { server?: LoginServer; warnings: string[] }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// https, no user:password@, no query or fragment. A local-stack build also takes http on localhost.
export function isValidIssuer(issuer: string, localPort: string = localStackPort): boolean {
  let url: URL
  try {
    url = new URL(issuer)
  } catch {
    return false
  }
  if (url.username || url.password || url.search || url.hash) return false
  if (url.protocol === 'http:') return isLocalDomain(url.hostname, localPort)
  return url.protocol === 'https:'
}

export function loginServerFileUrl(issuer: string, localPort: string = localStackPort): string | null {
  return isValidIssuer(issuer, localPort) ? new URL('/.well-known/pyobs.json', issuer).href : null
}

// What the user is shown: the host that will ask for the password.
export function loginHost(issuer: string): string {
  try {
    return new URL(issuer).host
  } catch {
    return issuer
  }
}

// A plain lowercase host name with at least two labels, the last one not a number (so no IP address).
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/

export function parseLoginServer(raw: unknown, issuer: string, localPort: string = localStackPort): ParsedLoginServer {
  if (!isObject(raw)) return { warnings: ['The login server file is not valid.'] }
  if (raw.version !== 1) return { warnings: ['The login server file has a format this app does not know.'] }
  const entry = (Array.isArray(raw.login_servers) ? raw.login_servers : [])
    .filter(isObject)
    .find((e) => e.issuer === issuer)
  if (!entry) return { warnings: ['The login server file does not list this login server.'] }
  const clientId = clientIdOverride || (typeof entry.client_id === 'string' ? entry.client_id : '')
  if (!clientId) return { warnings: ['The login server file names no client for the app.'] }

  const warnings: string[] = []
  const tokenDomains: string[] = []
  for (const domain of Array.isArray(entry.token_domains) ? entry.token_domains : []) {
    if (typeof domain === 'string' && (DOMAIN.test(domain) || isLocalDomain(domain, localPort))) tokenDomains.push(domain)
    else warnings.push(`Ignored the token domain "${String(domain)}": not a domain name.`)
  }
  const name = typeof entry.name === 'string' && entry.name ? entry.name : undefined
  return { server: { issuer, clientId, ...(name ? { name } : {}), tokenDomains }, warnings }
}

export function fetchLoginServerFile(issuer: string): Promise<FileFetch> {
  const url = loginServerFileUrl(issuer)
  return url ? fetchJsonFile(url) : Promise.resolve({ kind: 'none' })
}

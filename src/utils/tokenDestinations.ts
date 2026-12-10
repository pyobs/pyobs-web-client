import { tokenDomains } from '@/composables/useLoginServer'
import { isLocalDomain, localStackPort } from './localStack'

// Where the app may send a Keycloak token. A token is valid at every backend that has an audience
// mapper for it, and a site's `pyobs.json` can come from any domain a user adds, so tokens only go to
// the domains the login server's own file lists (and below them). Other domains keep working for XMPP.
// See utils/loginServer.ts.
export function mayReceiveToken(
  url: string,
  domains: readonly string[] = tokenDomains(),
  localPort: string = localStackPort,
): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  // No user:password@ in front of the host, it has no use here and makes URLs look like another host.
  if (parsed.username || parsed.password) return false
  const host = parsed.hostname
  // A development build with a local stack: plain http, but only to this machine.
  if (parsed.protocol === 'http:') return isLocalDomain(host, localPort)
  if (parsed.protocol !== 'https:') return false
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`))
}

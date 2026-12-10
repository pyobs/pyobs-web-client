import { isLocalDomain, localStackPort } from './localStack'

// Where the app may send a Keycloak token. A token from `pyobs-app` is valid at every backend that
// has an audience mapper for it, and `pyobs.json` can come from any domain a user adds, so tokens
// only go to services on our own site domains (and below them). Other domains keep working for XMPP.
// A new site needs an app release. See specs/design/integrated-site-services.md, "Roles".
export const TOKEN_DOMAINS: readonly string[] = [
  'iag50srv.astro.physik.uni-goettingen.de',
  'iagvtsrv.astro.physik.uni-goettingen.de',
  'monet.saao.ac.za',
  'monet.as.utexas.edu',
  'monet.uni-goettingen.de',
]

export function mayReceiveToken(
  url: string,
  domains: readonly string[] = TOKEN_DOMAINS,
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

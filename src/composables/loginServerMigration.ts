// Up to 0.22 the login server and the token domains were built in. An install that has signed in keeps
// that server without being asked, and starts with the old list so that an update while offline still
// works. The first answer from the server replaces it. Remove this file two releases after 0.23.
const LEGACY_ISSUER = 'https://auth.monet.uni-goettingen.de/realms/pyobs'
const LEGACY_CLIENT_ID = 'pyobs-app'
const LEGACY_TOKEN_DOMAINS = [
  'iag50srv.astro.physik.uni-goettingen.de',
  'iagvtsrv.astro.physik.uni-goettingen.de',
  'monet.saao.ac.za',
  'monet.as.utexas.edu',
  'monet.uni-goettingen.de',
]
// Set by every login since 0.15, cleared by "Sign out" (useKeycloak.ts).
const USED_KEY = 'pyobs_keycloak_used'

export function migrateLoginServer(serverKey: string, trustKey: string): void {
  try {
    if (localStorage.getItem(serverKey) !== null || localStorage.getItem(USED_KEY) === null) return
    // Issuer and client ID exactly as before: the stored login is found by them.
    const server = { issuer: LEGACY_ISSUER, clientId: LEGACY_CLIENT_ID, acceptedFrom: 'migration', acceptedAt: Date.now() }
    const raw = {
      version: 1,
      login_servers: [{ issuer: LEGACY_ISSUER, client_id: LEGACY_CLIENT_ID, token_domains: LEGACY_TOKEN_DOMAINS }],
    }
    localStorage.setItem(trustKey, JSON.stringify({ issuer: LEGACY_ISSUER, raw, fetchedAt: 0 }))
    localStorage.setItem(serverKey, JSON.stringify(server))
  } catch {
    // storage blocked: the user picks the server again
  }
}

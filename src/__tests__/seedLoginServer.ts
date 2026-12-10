// A chosen login server with its list of token domains, as an install has it after the first sign-in.
// Import this before the code under test: the store reads localStorage when it is loaded.
export const ISSUER = 'https://auth.monet.uni-goettingen.de/realms/pyobs'
export const TOKEN_DOMAINS = ['iag50srv.astro.physik.uni-goettingen.de', 'monet.saao.ac.za']

export function seedLoginServer(): void {
  const raw = { version: 1, login_servers: [{ issuer: ISSUER, client_id: 'pyobs-app', token_domains: TOKEN_DOMAINS }] }
  localStorage.setItem('pyobs_login_server', JSON.stringify({ issuer: ISSUER, clientId: 'pyobs-app', acceptedFrom: 'test', acceptedAt: 0 }))
  localStorage.setItem('pyobs_login_trust', JSON.stringify({ issuer: ISSUER, raw, fetchedAt: Date.now() }))
}

seedLoginServer()

import type { Page } from '@playwright/test'

// A route-mocked Keycloak for the e2e tests that need a login but no real server: the silent login
// answers at once and every token request gives a fresh access token.
export const ISSUER = 'https://auth.monet.uni-goettingen.de/realms/pyobs'
export const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

// What a site file says about its login.
export const KEYCLOAK = { issuer: ISSUER, client_id: 'pyobs-app' }

const TOKEN_DOMAINS = ['iag50srv.astro.physik.uni-goettingen.de', 'monet.saao.ac.za', 'monet.uni-goettingen.de']

export async function mockKeycloak(page: Page): Promise<void> {
  let nonce = ''

  // The login server's own file: which domains may get a token.
  await page.route(`${new URL(ISSUER).origin}/.well-known/pyobs.json`, (route) =>
    route.fulfill({ headers: CORS, json: { version: 1, login_servers: [{ ...KEYCLOAK, token_domains: TOKEN_DOMAINS }] } }),
  )

  await page.route(`${ISSUER}/.well-known/openid-configuration`, (route) =>
    route.fulfill({
      headers: CORS,
      json: {
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/protocol/openid-connect/auth`,
        token_endpoint: `${ISSUER}/protocol/openid-connect/token`,
        end_session_endpoint: `${ISSUER}/protocol/openid-connect/logout`,
        jwks_uri: `${ISSUER}/protocol/openid-connect/certs`,
      },
    }),
  )
  await page.route(`${ISSUER}/protocol/openid-connect/auth*`, (route) => {
    const url = new URL(route.request().url())
    nonce = url.searchParams.get('nonce') ?? ''
    const back = new URL(url.searchParams.get('redirect_uri')!)
    back.searchParams.set('code', 'code-1')
    back.searchParams.set('state', url.searchParams.get('state')!)
    return route.fulfill({ status: 302, headers: { Location: back.href } })
  })
  await page.route(`${ISSUER}/protocol/openid-connect/token`, (route) => {
    const now = Math.floor(Date.now() / 1000)
    const idToken = [
      b64({ alg: 'none' }),
      b64({ iss: ISSUER, sub: 'tim', aud: 'pyobs-app', iat: now, exp: now + 300, nonce }),
      'x',
    ].join('.')
    return route.fulfill({
      headers: CORS,
      json: {
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        id_token: idToken,
        token_type: 'Bearer',
        expires_in: 300,
        scope: 'openid',
      },
    })
  })
}

import { test, expect, type Page, type Route } from '@playwright/test'

// The admin screens against a route-mocked Keycloak and web-admin: the suite has no fixture for
// either, so this deviates from "no mocked backend". The live check is manual (see
// specs/plans/2026-12-08-web-admin-in-app.md). Needs no XMPP server.

const DOMAIN = 'iag50srv.astro.physik.uni-goettingen.de'
const API = `https://admin.${DOMAIN}/api/`
const ISSUER = 'https://auth.monet.uni-goettingen.de/realms/pyobs'
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

type Mock = { calls: string[]; admin: { status: number }; actions: string[] }

// Keycloak answers the silent login at once; web-admin answers like 2.9.0.
async function mockBackend(page: Page, options: { adminStatus?: number } = {}): Promise<Mock> {
  const mock: Mock = { calls: [], admin: { status: options.adminStatus ?? 200 }, actions: [] }
  let nonce = ''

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
      json: { access_token: 'access-1', id_token: idToken, token_type: 'Bearer', expires_in: 300, scope: 'openid' },
    })
  })

  await page.route(`https://${DOMAIN}/.well-known/pyobs.json`, (route) =>
    route.fulfill({
      headers: CORS,
      json: { version: 1, name: 'IAG50', services: [{ type: 'admin', url: `https://admin.${DOMAIN}/`, api: API }] },
    }),
  )

  await page.route(`${API}**`, async (route: Route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const url = new URL(request.url())
    mock.calls.push(`${request.method()} ${url.pathname}${url.search}`)
    if (url.pathname.endsWith('/app/')) {
      return route.fulfill({ headers: CORS, json: { api_version: 1, bearer: true, features: ['status'] } })
    }
    if (mock.admin.status !== 200) return route.fulfill({ status: mock.admin.status, headers: CORS, json: { error: 'no' } })
    if (url.pathname.endsWith('/app/me/')) {
      return route.fulfill({
        headers: CORS,
        json: { username: 'tim', hosts: [{ name: 'iag50srv', label: 'iag50srv' }, { name: 'iag50cam', label: 'iag50cam' }] },
      })
    }
    if (url.pathname.endsWith('/statuses/')) {
      const cam = url.searchParams.get('host') === 'iag50cam'
      return route.fulfill({
        headers: CORS,
        json: {
          modules: cam
            ? [{ name: 'camera', status: 'failed', stats: null, restarting: false }]
            : [
                { name: 'telescope', status: 'running', stats: { uptime_seconds: 3700, memory_mb: 120 }, restarting: false },
                { name: 'dome', status: 'stopped', stats: null, restarting: false },
              ],
          installed: {},
        },
      })
    }
    if (url.pathname.endsWith('/logs/')) {
      return route.fulfill({
        headers: CORS,
        json: { lines: ['2026-12-08 10:00:00 [INFO] started', '2026-12-08 10:00:01 [ERROR] something broke ' + 'x'.repeat(200)] },
      })
    }
    if (request.method() === 'POST') {
      mock.actions.push(url.pathname)
      return route.fulfill({ headers: CORS, json: { success: true, output: 'Restart requested' } })
    }
    return route.fulfill({ status: 404, headers: CORS, json: {} })
  })
  return mock
}

// A browser that has logged in before, with a profile on the site.
async function seed(page: Page) {
  await page.addInitScript((domain) => {
    localStorage.setItem('pyobs_keycloak_used', '1')
    if (!localStorage.getItem('pyobs_profiles')) {
      const profile = { id: 'p1', label: 'IAG50', domain, xmpp: { jid: `tim@${domain}` }, services: {} }
      localStorage.setItem('pyobs_profiles', JSON.stringify([profile]))
      localStorage.setItem('pyobs_active_profile', 'p1')
    }
  }, DOMAIN)
}

test('lists the modules of all hosts and opens a module', async ({ page }) => {
  await seed(page)
  const mock = await mockBackend(page)
  await page.goto(`/admin/${DOMAIN}`)

  await expect(page.getByText('1 running')).toBeVisible({ timeout: 15000 })
  await expect(page.getByText('1 with problems')).toBeVisible()
  await expect(page.getByText('telescope')).toBeVisible()
  await expect(page.getByText('camera')).toBeVisible()
  expect(mock.calls.some((c) => c.includes('host=iag50cam'))).toBe(true)

  await page.getByRole('button', { name: 'iag50cam', exact: true }).click()
  await expect(page.getByText('telescope')).toBeHidden()

  await page.getByRole('button', { name: 'All', exact: true }).click()
  await page.getByText('telescope').click()
  await expect(page.getByRole('heading', { name: 'telescope' })).toBeVisible()
  await expect(page.getByText('something broke')).toBeVisible()
})

test('restart needs two taps', async ({ page }) => {
  await seed(page)
  const mock = await mockBackend(page)
  await page.goto(`/admin/${DOMAIN}/iag50srv/telescope`)

  const restart = page.getByRole('button', { name: 'Restart' })
  await restart.click()
  expect(mock.actions).toEqual([])
  await page.getByRole('button', { name: 'Tap again to restart' }).click()
  await expect(page.getByText('Restart requested')).toBeVisible()
  expect(mock.actions).toEqual(['/api/modules/telescope/restart/'])
})

test('a 403 says there is no admin access', async ({ page }) => {
  await seed(page)
  await mockBackend(page, { adminStatus: 403 })
  await page.goto(`/admin/${DOMAIN}`)
  await expect(page.getByText('Your account has no admin access at IAG50.')).toBeVisible({ timeout: 15000 })
})

test('a 401 shows the sign-in card', async ({ page }) => {
  await seed(page)
  await mockBackend(page, { adminStatus: 401 })
  await page.goto(`/admin/${DOMAIN}`)
  await expect(page.getByText('Your login has ended')).toBeVisible({ timeout: 15000 })
})

test('the admin entry shows in the profile list without XMPP', async ({ page }) => {
  await seed(page)
  await mockBackend(page)
  await page.goto('/')
  await page.getByTitle('Admin').click()
  await expect(page).toHaveURL(new RegExp(`/admin/${DOMAIN}$`))
})

test('signing in on the profile list brings the admin entry', async ({ page }) => {
  // A browser that never logged in: no used flag.
  await page.addInitScript((domain) => {
    const profile = { id: 'p1', label: 'IAG50', domain, xmpp: { jid: `tim@${domain}` }, services: {} }
    localStorage.setItem('pyobs_profiles', JSON.stringify([profile]))
    localStorage.setItem('pyobs_active_profile', 'p1')
  }, DOMAIN)
  await mockBackend(page)
  await page.goto('/')
  await expect(page.getByText('IAG50', { exact: true })).toBeVisible()
  await expect(page.getByTitle('Admin')).toHaveCount(0)

  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Signed in as')).toBeVisible({ timeout: 15000 })
  await expect(page.getByTitle('Admin')).toBeVisible()
})

test('no admin entry for a site without an admin service', async ({ page }) => {
  await seed(page)
  await mockBackend(page)
  await page.route(`https://${DOMAIN}/.well-known/pyobs.json`, (route) =>
    route.fulfill({ headers: CORS, json: { version: 1, name: 'IAG50', services: [] } }),
  )
  await page.goto('/')
  await expect(page.getByText('IAG50', { exact: true })).toBeVisible()
  await expect(page.getByTitle('Admin')).toHaveCount(0)
})

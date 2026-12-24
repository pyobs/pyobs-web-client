import { test, expect, type Page, type Route } from '@playwright/test'
import { CORS, KEYCLOAK, mockKeycloak } from './keycloakMock'

// The admin screens against a route-mocked Keycloak and web-admin: the suite has no fixture for
// either, so this deviates from "no mocked backend". The live check is manual (see
// specs/plans/2026-12-08-web-admin-in-app.md). Needs no XMPP server.

const DOMAIN = 'iag50srv.astro.physik.uni-goettingen.de'
const API = `https://admin.${DOMAIN}/api/`

type Mock = { calls: string[]; admin: { status: number }; actions: string[] }

// Keycloak answers the silent login at once; web-admin answers like 2.9.0.
async function mockBackend(page: Page, options: { adminStatus?: number } = {}): Promise<Mock> {
  const mock: Mock = { calls: [], admin: { status: options.adminStatus ?? 200 }, actions: [] }
  await mockKeycloak(page)

  await page.route(`https://${DOMAIN}/.well-known/pyobs.json`, (route) =>
    route.fulfill({
      headers: CORS,
      json: { version: 1, name: 'IAG50', keycloak: KEYCLOAK, services: [{ type: 'admin', url: `https://admin.${DOMAIN}/`, api: API }] },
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

// A browser that has logged in before, with a saved login on the site (seeded in the 0.19.0 format and
// migrated to the site and login lists at the start).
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

test('the admin entry shows in the site list without XMPP', async ({ page }) => {
  await seed(page)
  await mockBackend(page)
  // The site list is the login screen.
  await page.goto('/login')
  await page.getByTitle('Admin').click()
  await expect(page).toHaveURL(new RegExp(`/admin/${DOMAIN}$`))
})

test('signing in on the site list brings the admin entry', async ({ page }) => {
  // A browser that never logged in: no used flag.
  await page.addInitScript((domain) => {
    const profile = { id: 'p1', label: 'IAG50', domain, xmpp: { jid: `tim@${domain}` }, services: {} }
    localStorage.setItem('pyobs_profiles', JSON.stringify([profile]))
    localStorage.setItem('pyobs_active_profile', 'p1')
  }, DOMAIN)
  await mockBackend(page)
  await page.goto('/')
  // The migrated label is on the site and on its login.
  await expect(page.getByText('IAG50', { exact: true }).first()).toBeVisible()
  await expect(page.getByTitle('Admin')).toHaveCount(0)

  // The hub is app only, so a browser stays on the site list after the sign-in.
  await page.getByRole('button', { name: 'Sign in' }).click()
  // The first sign-in asks which server gets the password.
  await expect(page.getByTestId('login-server-host')).toHaveText('auth.monet.uni-goettingen.de')
  await page.getByTestId('login-server-yes').click()
  await expect(page.getByTitle('Admin')).toBeVisible({ timeout: 15000 })
  await expect(page).not.toHaveURL(/\/hub/)
})

test('no admin entry for a site without an admin service', async ({ page }) => {
  await seed(page)
  await mockBackend(page)
  await page.route(`https://${DOMAIN}/.well-known/pyobs.json`, (route) =>
    route.fulfill({ headers: CORS, json: { version: 1, name: 'IAG50', services: [] } }),
  )
  await page.goto('/')
  // The migrated label is on the site and on its login.
  await expect(page.getByText('IAG50', { exact: true }).first()).toBeVisible()
  await expect(page.getByTitle('Admin')).toHaveCount(0)
})

const LOG_LINES = [
  '2026-12-23 23:59:58 [INFO] (telescope) telescope.py:88 Tracking started.',
  '2026-12-24 14:02:11 [DEBUG] (telescope) telescope.py:112 Reading encoders.',
  '2026-12-24 14:02:12 [INFO] (telescope) fits.py:412 Writing image to /cache/pyobs-20261224-0042-' + 'x'.repeat(300) + '.fits',
  '2026-12-24 14:02:14 [WARNING] (telescope) guiding.py:51 Tracking error 1.8 arcsec',
  '2026-12-24 14:02:15 [ERROR] (telescope) module.py:301 Move failed\nTraceback (most recent call last):\n  File "/opt/pyobs/telescope.py", line 12, in move\n    await self._slew()\nTimeoutError: no answer',
]

async function mockLogs(page: Page) {
  await page.route(`${API}modules/telescope/logs/**`, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    // web-admin's `before` includes its second.
    const older = new URL(route.request().url()).searchParams.has('before')
    return route.fulfill({ headers: CORS, json: { lines: older ? LOG_LINES.slice(0, 1) : LOG_LINES } })
  })
}

test('log lines are short on a phone and open with a tap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await seed(page)
  await mockBackend(page)
  await mockLogs(page)
  await page.goto(`/admin/${DOMAIN}/iag50srv/telescope`)

  await expect(page.getByText('24 Dec 2026, UTC')).toBeVisible({ timeout: 15000 })
  const warning = page.getByTestId('log-line').filter({ hasText: 'Tracking error' })
  await expect(warning).toContainText('14:02:14')
  await expect(warning).toContainText('W')
  await expect(page.getByText('guiding.py:51')).toHaveCount(0)

  // A long path makes neither the page nor the log wider, and takes three lines at most.
  const long = page.getByTestId('log-line').filter({ hasText: 'Writing image' })
  expect((await long.boundingBox())!.height).toBeLessThan(65)
  expect(await long.evaluate((el) => el.parentElement!.scrollWidth <= el.parentElement!.clientWidth)).toBe(true)

  await warning.click()
  await expect(page.getByTestId('log-opened')).toContainText('[WARNING] (telescope) guiding.py:51')
  await warning.click()
  await expect(page.getByTestId('log-opened')).toHaveCount(0)

  await page.getByLabel('Full lines').check()
  await expect(page.getByText('guiding.py:51')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Full lines')).toBeChecked({ timeout: 15000 })
})

test('older lines do not repeat the oldest one', async ({ page }) => {
  await seed(page)
  await mockBackend(page)
  await mockLogs(page)
  await page.goto(`/admin/${DOMAIN}/iag50srv/telescope`)
  await page.getByRole('button', { name: 'Load older lines' }).click({ timeout: 15000 })
  await expect(page.getByText('No older lines available.')).toBeVisible()
  await expect(page.getByText('Tracking started.')).toHaveCount(1)
  // The desktop has room for the source.
  await expect(page.getByText('guiding.py:51')).toBeVisible()
})

import { test, expect, type Page } from '@playwright/test'
import { CORS, KEYCLOAK, mockKeycloak } from './keycloakMock'
import { mockXmpp } from './xmppMock'

// The Logs page of a site in the app: web-admin's logs, or the live ones from the modules. Everything is mocked.

const SITE = 'north.monet.uni-goettingen.de'
const API = `https://admin.${SITE}/api/`

type Admin = { status: number; features: string[] }

async function start(page: Page, services: ('admin' | 'portal')[] = ['admin']) {
  const admin: Admin = { status: 200, features: ['all_logs'] }
  await mockKeycloak(page)
  await page.route(`https://${SITE}/.well-known/pyobs.json`, (route) =>
    route.fulfill({
      headers: CORS,
      json: {
        version: 1, name: 'North', keycloak: KEYCLOAK, xmpp: { domain: SITE, websocket: `wss://${SITE}/ws` },
        services: services.map((type) => ({ type, url: `https://${type}.${SITE}/`, api: `https://${type}.${SITE}/api/` })),
      },
    }),
  )
  await page.route(`https://portal.${SITE}/**`, (route) => route.fulfill({ status: 404, headers: CORS, json: {} }))
  await page.route(`${API}**`, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const path = new URL(route.request().url()).pathname
    if (admin.status >= 500) return route.fulfill({ status: admin.status, headers: CORS, json: {} })
    if (path.endsWith('/app/')) return route.fulfill({ headers: CORS, json: { api_version: 1, bearer: true, features: admin.features } })
    if (admin.status !== 200) return route.fulfill({ status: admin.status, headers: CORS, json: { error: 'no' } })
    if (path.endsWith('/app/me/')) return route.fulfill({ headers: CORS, json: { username: 'tim', hosts: [{ name: 'mn', label: 'mn' }] } })
    if (path.endsWith('/statuses/'))
      return route.fulfill({ headers: CORS, json: { modules: [{ name: 'dome', status: 'running', stats: null, restarting: false }], installed: {} } })
    return route.fulfill({ headers: CORS, json: { lines: ['2026-12-27 14:00:00 [INFO] (dome) dome.py:9 From the admin'], unreachable_hosts: [] } })
  })
  const xmpp = await mockXmpp(page, SITE)
  await page.addInitScript((site) => {
    localStorage.setItem('pyobs_keycloak_used', '1')
    localStorage.setItem('pyobs_app_features', '1')
    if (localStorage.getItem('pyobs_site_list')) return
    localStorage.setItem('pyobs_site_list', JSON.stringify([{ domain: site }]))
    localStorage.setItem('pyobs_xmpp_logins', JSON.stringify([{ jid: `tim@${site}` }]))
  }, SITE)
  await page.setViewportSize({ width: 390, height: 844 })
  return { admin, xmpp }
}

// Connects, and goes to the Logs page without a reload.
async function connect(page: Page) {
  await page.goto(`/login?connect=tim@${SITE}`)
  await page.getByPlaceholder('••••••••').fill('right')
  await page.getByRole('button', { name: /Connect$/ }).click()
  await page.getByTestId('site-nav-logs').click()
  await expect(page).toHaveURL(new RegExp(`/logs/${SITE}$`))
}

const panel = (page: Page) => page.getByTestId('log-panel')
const showLive = (page: Page) => page.getByRole('button', { name: 'Show live logs' })
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
}

test('admin logs, also when connected, with the bar and the old address', async ({ page }) => {
  await start(page)
  await page.goto(`/admin/${SITE}/logs`)
  await expect(page).toHaveURL(new RegExp(`/logs/${SITE}$`))
  await expect(panel(page)).toContainText('From the admin', { timeout: 15000 })
  await expect(page.getByTestId('site-nav-logs')).toHaveAttribute('aria-current', 'page')
  // The panel ends above the bar.
  const [log, bar] = [await panel(page).boundingBox(), await page.getByTestId('site-nav').boundingBox()]
  expect(log!.y + log!.height).toBeLessThanOrEqual(bar!.y)
  await shot(page, 'logs-admin')
  await connect(page)
  await expect(panel(page)).toContainText('From the admin')
  await page.getByTestId('site-nav-admin').click()
  await expect(page.getByText('1 running')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Logs', exact: true })).toHaveCount(0)
})

test('without admin: connect, then live logs', async ({ page }) => {
  const { xmpp } = await start(page, ['portal'])
  await page.goto(`/logs/${SITE}`)
  await expect(page.getByText('North has no admin service for this app.')).toBeVisible({ timeout: 15000 })
  await shot(page, 'logs-none')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/xmpp/${SITE}$`))

  await connect(page)
  await expect(page.getByTestId('log-since')).toHaveText(/^Live, since \d\d:\d\d UTC\. Earlier lines are not available\.$/)
  await expect(panel(page)).toContainText('No lines yet.')
  xmpp.log('camera', { time: '2026-12-27T14:02:11.5', level: 'INFO', filename: 'cam.py', line: 4, message: 'Exposure finished' })
  xmpp.log('dome', { time: '2026-12-27T14:02:12.5', level: 'ERROR', filename: 'dome.py', line: 9, message: 'Stuck ' + 'x'.repeat(200) })
  await expect(page.getByTestId('log-module')).toHaveText(['camera', 'dome'])
  await expect(page.getByTestId('log-line').first()).toContainText('14:02:11')
  expect(await panel(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(await page.locator('html').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(390)
  await shot(page, 'logs-live')

  await page.getByLabel('Level').selectOption('error')
  await expect(page.getByTestId('log-line')).toHaveCount(1)
  await page.getByLabel('Level').selectOption('')
  await page.getByLabel('Module').selectOption('camera')
  await expect(page.getByTestId('log-line')).toHaveText([/Exposure finished/])
  await page.getByLabel('Module').selectOption('')
  await page.getByLabel('Filter').fill('STUCK')
  await expect(page.getByTestId('log-line')).toHaveText([/Stuck/])
  await page.getByLabel('Filter').fill('')

  // Standing still.
  await page.getByLabel('Auto-refresh').uncheck()
  xmpp.log('dome', { time: '2026-12-27T14:02:13', level: 'INFO', message: 'Later' })
  await page.waitForTimeout(700)
  await expect(page.getByTestId('log-line')).toHaveCount(2)
  await page.getByLabel('Auto-refresh').check()
  await expect(panel(page)).toContainText('Later')

  // A lost connection comes back by itself, the lines stay.
  xmpp.drop()
  await expect(panel(page)).toContainText('Connected again, lines may be missing', { timeout: 15000 })
  await expect(panel(page)).toContainText('Later')
  await page.getByRole('button', { name: 'Clear' }).click()
  await expect(panel(page)).toHaveText('No lines yet.')
})

test('follows at the end, stays put when scrolled up', async ({ page }) => {
  const { xmpp } = await start(page, ['portal'])
  await connect(page)
  const line = (i: number) => xmpp.log('dome', { time: `2026-12-27T14:00:${String(i).padStart(2, '0')}`, level: 'INFO', message: `Position ${i}.` })
  for (let i = 0; i < 59; i++) line(i)
  await expect(page.getByText('Position 58.')).toBeInViewport()
  // Also when the page is opened with lines that are already there.
  await page.getByTestId('site-nav-overview').click()
  await expect(page).toHaveURL(/\/site\//)
  await page.getByTestId('site-nav-logs').click()
  await expect(page.getByText('Position 58.')).toBeInViewport()
  await panel(page).evaluate((el) => (el.scrollTop = 100))
  line(59)
  await page.getByRole('button', { name: 'New lines' }).click()
  await expect(page.getByText('Position 59.')).toBeInViewport()
  await expect(page.getByRole('button', { name: 'New lines' })).toHaveCount(0)
})

test('no access: live logs at once, with the reason', async ({ page }) => {
  const { admin } = await start(page)
  admin.status = 403
  await connect(page)
  await expect(page.getByText('Your account has no admin access at North.')).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('log-since')).toBeVisible()
})

test('admin does not answer: the live logs only when asked for', async ({ page }) => {
  const { admin, xmpp } = await start(page)
  admin.status = 503
  await connect(page)
  await expect(page.getByText('Admin is not available at North right now.')).toBeVisible({ timeout: 15000 })
  await expect(panel(page)).toHaveCount(0)
  await shot(page, 'logs-down')
  await showLive(page).click()
  xmpp.log('dome', { time: '2026-12-27T14:02:13', level: 'INFO', message: 'Still here' })
  await expect(panel(page)).toContainText('Still here')
  await shot(page, 'logs-chosen')
  await page.getByRole('button', { name: 'Back to the admin logs' }).click()
  await expect(showLive(page)).toBeVisible()
})

test('the login has ended: sign in, or the live logs', async ({ page }) => {
  const { admin } = await start(page)
  await connect(page)
  await expect(panel(page)).toContainText('From the admin', { timeout: 15000 })
  admin.status = 401
  await expect(page.getByText('Your login has ended.')).toBeVisible({ timeout: 15000 })
  await showLive(page).click()
  await expect(page.getByTestId('log-since')).toBeVisible()
})

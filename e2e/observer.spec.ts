import { test, expect, type Page } from '@playwright/test'
import { CORS, KEYCLOAK, mockKeycloak } from './keycloakMock'

// Someone with access to the portal and the archive only: no XMPP login, refused by web-admin and the pipeline. Everything is mocked.

const SITE = 'monet.saao.ac.za'
const PIPELINE = 'https://pipeline.monet.uni-goettingen.de/api/'
const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })))

type Mock = { status: object | null; admin: number; adminAsked: number; portalAsked: number }
async function mockSite(page: Page, options: { keycloak?: boolean } = {}): Promise<Mock> {
  const mock: Mock = { status: null, admin: 403, adminAsked: 0, portalAsked: 0 }
  await page.addInitScript(() => localStorage.setItem('pyobs_app_features', '1'))
  await mockKeycloak(page)
  const services = [
    { type: 'admin', url: `https://admin.${SITE}/`, api: `https://admin.${SITE}/api/` },
    { type: 'portal', url: `https://observe.${SITE}/`, api: `https://observe.${SITE}/api/` },
    { type: 'archive', url: 'https://archive.monet.uni-goettingen.de/', api: 'https://archive.monet.uni-goettingen.de/api/', site: 'monets' },
    { type: 'pipeline', url: PIPELINE, api: PIPELINE, site: 'monets' },
  ]
  await page.route(new RegExp(`https://([a-z]+\\.)?(${SITE.replace(/\./g, '\\.')}|monet\\.uni-goettingen\\.de)/`), (route) => {
    const url = new URL(route.request().url())
    if (url.hostname.startsWith('auth.')) return route.fallback()
    const send = (json: unknown, status = 200) => route.fulfill({ status, headers: CORS, json: json as object })
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (url.pathname.endsWith('/pyobs.json'))
      return send({ version: 1, name: 'MONET South', ...(options.keycloak === false ? {} : { keycloak: KEYCLOAK }), xmpp: { websocket: `wss://${SITE}/ws` }, services })
    if (url.hostname.startsWith('admin.')) {
      if (url.pathname.endsWith('/app/')) return send({ api_version: 1, bearer: true, features: [] })
      mock.adminAsked++
      if (mock.admin !== 200) return send({ error: 'Not in a required group' }, mock.admin)
      return url.pathname.endsWith('/app/me/') ? send({ username: 'o', hosts: [{ name: 'h', label: 'h' }] }) : send({ modules: [{ name: 'camera', status: 'running' }], installed: {} })
    }
    if (url.hostname.startsWith('observe.')) {
      mock.portalAsked++
      if (url.pathname.endsWith('/me/')) return send({ username: 'o', is_superuser: false })
      if (url.pathname.endsWith('/status/')) return mock.status ? send(mock.status) : send({ detail: 'Not found.' }, 404)
      return send({ count: 0, next: null, previous: null, results: [] })
    }
    return send({ error: 'no' }, 403)
  })
  return mock
}

for (const viewport of [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
]) {
  test(`first start on a ${viewport.name}: the telescope, the pyobs account, then only what the account may use`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const mock = await mockSite(page)
    await page.goto('/')
    const start = page.getByTestId('first-start')
    await expect(start).toBeVisible()
    await expect(start.getByText('XMPP')).toHaveCount(1)
    await shot(page, `first-start-${viewport.name}`)

    // A pasted web address will do.
    await page.getByLabel('Address of your telescope').fill(`https://${SITE}/some/page`)
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByTestId('login-server-host')).toHaveText('auth.monet.uni-goettingen.de')
    await shot(page, `first-start-confirm-${viewport.name}`)
    await page.getByTestId('login-server-yes').click()

    await expect(page).toHaveURL(/\/hub$/, { timeout: 15000 })
    const card = page.getByTestId(`hub-card-${SITE}`)
    await expect(card).toContainText('No observation visible to you')
    await expect(page.getByText(/admin access/)).toHaveCount(0)
    await shot(page, `observer-hub-${viewport.name}`)

    await card.click()
    await expect(page.getByTestId('site-nav-schedule')).toBeAttached()
    for (const tab of ['logs', 'xmpp', 'reduction']) await expect(page.getByTestId(`site-nav-${tab}`), tab).toHaveCount(0)
    for (const tab of ['tasks', 'archive']) await expect(page.getByTestId(`site-nav-${tab}`), tab).toBeAttached()
    for (const line of ['modules', 'reduction']) await expect(page.getByTestId(`overview-${line}`), line).toHaveCount(0)
    await expect(page.getByText(/admin access|No access/)).toHaveCount(0)
    await shot(page, `observer-overview-${viewport.name}`)

    // A portal that tells what the telescope is doing.
    const until = new Date(Date.now() + 3600_000).toISOString()
    mock.status = { telescope: { state: 'observing', until, task: null }, roofs: [{ name: 'roof', state: 'open', updated: null }] }
    await page.getByRole('button', { name: 'Refresh' }).click()
    await expect(page.getByTestId('overview-observation')).toContainText(/Observing for another project \(until \d\d:\d\d\)/)
    await expect(page.getByTestId('overview-roof')).toHaveText('Roof: open')
    await shot(page, `observer-status-${viewport.name}`)
    await page.getByRole('button', { name: 'Back' }).click()
    await expect(card).toContainText('Observing for another project')
    await expect(card.getByTestId('hub-roof')).toHaveText('Roof: open')
    await shot(page, `observer-status-hub-${viewport.name}`)
    await card.click()

    // Access given later shows up with the refresh button.
    mock.admin = 200
    await page.getByRole('button', { name: 'Refresh' }).click()
    await expect(page.getByTestId('site-nav-logs')).toBeAttached()
    await expect(page.getByTestId('overview-modules')).toContainText('1 running')
  })
}

test('the card goes on asking the portal after web-admin has refused', async ({ page }) => {
  await page.clock.install()
  const mock = await mockSite(page)
  await page.addInitScript((domain) => {
    localStorage.setItem('pyobs_keycloak_used', '1')
    localStorage.setItem('pyobs_site_list', JSON.stringify([{ domain }]))
  }, SITE)
  await page.goto('/')
  await expect(page.getByTestId(`hub-card-${SITE}`)).toContainText('No observation visible to you', { timeout: 15000 })
  const [admin, portal] = [mock.adminAsked, mock.portalAsked]
  await page.clock.runFor(31_000)
  await expect.poll(() => mock.portalAsked).toBeGreaterThan(portal)
  expect(mock.adminAsked).toBe(admin)
})

test('first start: what can go wrong is said, and the expert login is one tap away', async ({ page }) => {
  await mockSite(page, { keycloak: false })
  await page.route('https://nothing.example/**', (route) => route.fulfill({ status: 404, headers: CORS, body: '' }))
  await page.goto('/')
  const go = async (text: string) => {
    await page.getByLabel('Address of your telescope').fill(text)
    await page.getByRole('button', { name: 'Continue' }).click()
  }
  await go('me@uni.example')
  await expect(page.getByRole('alert')).toContainText('not your own')
  await go('nothing.example')
  await expect(page.getByRole('alert')).toContainText('No telescope found at nothing.example')
  await go(SITE)
  await expect(page.getByRole('alert')).toHaveText('MONET South has no login with a pyobs account.')

  await page.getByRole('button', { name: 'Expert login (XMPP)' }).click()
  await expect(page.getByText('No sites yet.')).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByTestId('first-start')).toBeVisible()
})

test('an XMPP login on the device: the start screen as before', async ({ page }) => {
  await mockSite(page)
  await page.addInitScript((domain) => localStorage.setItem('pyobs_xmpp_logins', JSON.stringify([{ jid: `tim@${domain}` }])), SITE)
  await page.goto('/')
  await expect(page.getByTestId(`site-${SITE}`)).toBeVisible()
  await expect(page.getByTestId('first-start')).toHaveCount(0)
})

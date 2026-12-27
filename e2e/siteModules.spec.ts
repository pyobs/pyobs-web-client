import { test, expect, type Page, type Route } from '@playwright/test'
import { CORS, KEYCLOAK, mockKeycloak } from './keycloakMock'
import { mockXmpp, online, type XmppMock } from './xmppMock'

// The Modules page with both of its sources, web-admin and XMPP, and with each of them down
// (specs/plans/2026-12-27-modules-and-admin.md). Everything is mocked.

const SITE = 'north.monet.uni-goettingen.de'
const JID = `tim@${SITE}`
type Row = { name: string; status: string; comm_user: string | null; stats?: object | null; restarting?: boolean }
type Admin = {
  // How it answers: a status, or not at all (`down`: refuses, `hang`: silence).
  state: number | 'down' | 'hang'
  hangingHost: string
  hosts: Record<string, Row[]>
}
const running = (name: string, more: Partial<Row> = {}): Row => ({ name, status: 'running', comm_user: name, stats: { uptime_seconds: 3700 }, ...more })

async function start(page: Page, options: { admin?: Partial<Admin>; noAdmin?: boolean; app?: number; xmpp?: (x: XmppMock) => void } = {}) {
  online.clear()
  const admin: Admin = {
    state: 200,
    hangingHost: '',
    hosts: {
      mn1: [running('telescope', { comm_user: 'telescope-mn' }), running('camera'), running('lost'), running('eaf', { status: 'stopped', stats: null })],
      mn2: [running('weather', { status: 'failed', stats: null }), running('_test', { comm_user: 'camera', status: 'stopped', stats: null })],
    },
    ...options.admin,
  }
  await mockKeycloak(page)
  await page.route(`https://${SITE}/.well-known/pyobs.json`, (route) =>
    route.fulfill({
      headers: CORS,
      json: {
        version: 1, name: 'North', keycloak: KEYCLOAK, xmpp: { domain: SITE, websocket: `wss://${SITE}/ws` },
        services: [{ type: options.noAdmin ? 'portal' : 'admin', url: `https://admin.${SITE}/`, api: `https://admin.${SITE}/api/` }],
      },
    }),
  )
  await page.route(`https://admin.${SITE}/**`, async (route: Route) => {
    const url = new URL(route.request().url())
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (admin.state === 'hang') return
    if (admin.state === 'down') return route.abort('connectionrefused')
    const json = (body: object, status = 200) => route.fulfill({ status, headers: CORS, json: body })
    if (url.pathname.endsWith('/app/')) return json({ api_version: options.app ?? 1, bearer: true, features: ['status'] })
    if (admin.state !== 200) return json({ error: 'no' }, admin.state)
    if (url.pathname.endsWith('/app/me/')) return json({ username: 'tim', hosts: Object.keys(admin.hosts).map((name) => ({ name, label: name })) })
    const host = url.searchParams.get('host') ?? ''
    if (url.pathname.endsWith('/statuses/')) return host === admin.hangingHost ? undefined : json({ modules: admin.hosts[host] })
    return json({ lines: [] })
  })
  const xmpp = await mockXmpp(page, SITE, { 'telescope-mn': ['ITelescope'], camera: ['ICamera'], guest: ['IRoof'] })
  options.xmpp?.(xmpp)
  await page.addInitScript(([site, jid]) => {
    localStorage.setItem('pyobs_keycloak_used', '1')
    localStorage.setItem('pyobs_app_features', '1')
    localStorage.setItem('pyobs_site_list', JSON.stringify([{ domain: site }]))
    localStorage.setItem('pyobs_xmpp_logins', JSON.stringify([{ jid }]))
    localStorage.setItem(`capacitor-storage_pw:${jid}`, JSON.stringify('right'))
  }, [SITE, JID] as const)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/xmpp/${SITE}`)
  return { admin, xmpp }
}

const group = (page: Page, name: string) => page.getByTestId(`modules-${name}`)
const row = (page: Page, name: string) => page.getByTestId('modules-list').getByRole('button').filter({ hasText: name })
const card = (page: Page) => page.getByTestId('modules-card')
const connect = (page: Page) => card(page).getByRole('button', { name: 'Connect', exact: true }).click()
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
}
const SOON = { timeout: 2000 }

test('one list: processes without a connection, then with what they do', async ({ page }) => {
  await start(page)
  await expect(group(page, 'attention')).toContainText('weather')
  await expect(group(page, 'idle')).toContainText('Running')
  await expect(group(page, 'stopped')).toContainText('eaf')
  await expect(page.getByTestId('modules-counts')).toContainText('3 running')
  await shot(page, 'list-admin')

  await connect(page)
  // One row per module, by account and not by name, and a row for the one web-admin doesn't know.
  await expect(row(page, 'guest')).toHaveCount(1)
  await expect(card(page)).toHaveCount(0)
  await expect(row(page, 'telescope')).toHaveCount(1)
  await expect(row(page, 'camera')).toHaveCount(1)
  await expect(group(page, 'idle')).toContainText('Idle')
  await expect(group(page, 'attention').getByRole('button')).toHaveCount(1)
  await shot(page, 'list-both')

  // Controls if it is on XMPP, else the process. Back leads here.
  await row(page, 'telescope').click()
  await expect(page).toHaveURL(new RegExp(`/module/telescope-mn(@|%40)`))
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await row(page, 'weather').click()
  await expect(page).toHaveURL(new RegExp(`/admin/${SITE}/mn2/weather$`))
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/xmpp/${SITE}$`))

  await page.getByRole('button', { name: 'mn2', exact: true }).click()
  await expect(row(page, 'telescope')).toHaveCount(0)
  await expect(row(page, 'weather')).toHaveCount(1)
})

test('running but not on XMPP is a hint after a while, not a problem', async ({ page }) => {
  await start(page)
  await connect(page)
  await expect(row(page, 'guest')).toHaveCount(1)
  await expect(page.getByText('not seen on XMPP')).toHaveCount(0)
  await expect(row(page, 'lost')).toContainText('not seen on XMPP', { timeout: 28000 })
  await expect(group(page, 'attention')).not.toContainText('lost')
  await expect(page.getByText('not seen on XMPP')).toHaveCount(1)
})

for (const state of ['down', 'hang'] as const) {
  test(`web-admin ${state} from the start: the modules on XMPP are usable`, async ({ page }) => {
    const { admin } = await start(page, { admin: { state } })
    await expect(card(page).getByRole('button', { name: 'Connect', exact: true })).toBeVisible(SOON)
    await connect(page)
    await expect(row(page, 'camera')).toBeEnabled(SOON)
    await expect(page.getByText('Admin is not available at North right now.')).toBeVisible({ timeout: 10000 })
    await expect(group(page, 'attention')).toHaveCount(0)
    await shot(page, `list-admin-${state}`)
    // It comes back.
    admin.state = 200
    await page.getByRole('button', { name: 'Refresh' }).click()
    await expect(group(page, 'attention')).toContainText('weather', { timeout: 15000 })
    await expect(page.getByText('Admin is not available')).toHaveCount(0)
  })
}

test('web-admin goes down while the page is open, and comes back by itself', async ({ page }) => {
  test.setTimeout(75_000)
  const { admin } = await start(page)
  await connect(page)
  await expect(row(page, 'guest')).toHaveCount(1)
  admin.state = 'down'
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByText(/Admin can't be read right now \(data from \d+ s ago\)/)).toBeVisible({ timeout: 5000 })
  // Current: what is on XMPP. The rest is old, and the failed one still says so.
  await expect(row(page, 'camera')).not.toHaveClass(/stale/)
  await expect(row(page, 'camera')).not.toContainText('running')
  await expect(row(page, 'eaf')).toHaveClass(/stale/)
  await shot(page, 'list-admin-stale')
  await row(page, 'camera').click()
  await expect(page).toHaveURL(/\/module\/camera/)
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  admin.state = 200
  await expect(row(page, 'eaf')).not.toHaveClass(/stale/, { timeout: 45000 })
})

test('one host hangs: the others are there at once', async ({ page }) => {
  await start(page, { admin: { hangingHost: 'mn2' } })
  await expect(row(page, 'telescope')).toBeEnabled({ timeout: 8000 })
  await expect(page.getByText("mn2 can't be read right now.")).toBeVisible({ timeout: 20000 })
  await expect(row(page, 'telescope')).not.toHaveClass(/stale/)
})

test('XMPP hangs: the processes are usable, the attempt ends', async ({ page }) => {
  const { xmpp } = await start(page, { xmpp: (x) => x.hang() })
  await expect(row(page, 'telescope')).toBeEnabled({ timeout: 8000 })
  await connect(page)
  await expect(page.getByText('The server does not answer.')).toBeVisible({ timeout: 20000 })
  await page.goto(`/xmpp/${SITE}`)
  await expect(row(page, 'telescope')).toBeEnabled({ timeout: 8000 })
  await expect(page.getByText('not seen on XMPP')).toHaveCount(0)
  xmpp.accept()
  await connect(page)
  await expect(row(page, 'guest')).toHaveCount(1)
})

test('XMPP goes down while the page is open: the processes stay usable', async ({ page }) => {
  const { xmpp } = await start(page)
  await connect(page)
  await expect(row(page, 'guest')).toHaveCount(1)
  xmpp.refuse()
  xmpp.drop()
  await expect(card(page).getByRole('alert')).toBeVisible({ timeout: 10000 })
  await expect(page).toHaveURL(new RegExp(`/xmpp/${SITE}$`))
  await expect(row(page, 'guest')).toBeDisabled()
  await expect(group(page, 'attention').getByRole('button')).toHaveCount(1)
  await shot(page, 'list-xmpp-lost')
  await row(page, 'camera').click()
  await expect(page).toHaveURL(new RegExp(`/admin/${SITE}/mn1/camera$`))
  await page.getByRole('button', { name: 'Back', exact: true }).click()

  xmpp.accept()
  await connect(page)
  await expect(row(page, 'guest')).toBeEnabled()
  // A module that leaves is only a process again.
  xmpp.leave('guest')
  await expect(row(page, 'guest')).toHaveCount(0)
})

test('both down: the last known modules, and why', async ({ page }) => {
  const { admin, xmpp } = await start(page)
  await connect(page)
  await expect(row(page, 'guest')).toHaveCount(1)
  admin.state = 'down'
  xmpp.refuse()
  xmpp.drop()
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByText("Admin can't be read right now")).toBeVisible({ timeout: 5000 })
  await expect(card(page).getByRole('alert')).toBeVisible({ timeout: 10000 })
  for (const name of ['telescope', 'camera', 'guest', 'eaf']) await expect(row(page, name)).toHaveClass(/stale/)
  await shot(page, 'list-both-down')
})

test('no access, login ended, no or an old web-admin: the modules on XMPP', async ({ page }) => {
  const { admin } = await start(page, { admin: { state: 403 } })
  await expect(page.getByText('Your account has no admin access at North.')).toBeVisible({ timeout: 8000 })
  await connect(page)
  await expect(row(page, 'camera')).toHaveCount(1)
  admin.state = 401
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByText('Sign in to see and control the processes of the modules.')).toBeVisible({ timeout: 8000 })
  await expect(row(page, 'camera')).toBeEnabled()
  await shot(page, 'list-signin')
})

for (const [name, options] of [['no', { noAdmin: true }], ['an old', { app: 0 }]] as const) {
  test(`${name} web-admin: as before, without a word about it`, async ({ page }) => {
    await start(page, options)
    await connect(page)
    await expect(row(page, 'camera')).toHaveCount(1)
    await expect(page.getByTestId('modules-counts')).toHaveCount(0)
    await page.waitForTimeout(1000)
    await expect(page.locator('.alert')).toHaveCount(0)
  })
}

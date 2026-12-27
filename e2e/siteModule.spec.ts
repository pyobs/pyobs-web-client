import { test, expect, type Page } from '@playwright/test'
import { SITE, start } from './siteModulesMock'

// The page of one module: its controls (XMPP) and its process (web-admin), and each of the two while the other is down
// (specs/plans/2026-12-27-modules-and-admin.md). Everything is mocked.

const PROCESS = `/xmpp/${SITE}/process/mn1`
const controls = (page: Page) => page.getByTestId('module-controls')
const process_ = (page: Page) => page.getByTestId('module-process')
const head = (page: Page) => process_(page).getByRole('button', { name: /^Process/ })
const inProcess = (page: Page, name: string) => process_(page).getByRole('button', { name, exact: true })
const card = (page: Page) => page.getByTestId('modules-card')
const connect = (page: Page) => card(page).getByRole('button', { name: 'Connect', exact: true }).click()
// The camera's widget.
const widget = (page: Page) => controls(page).getByRole('button', { name: 'Expose', exact: true })
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
}
const fits = (page: Page) => page.locator('html').evaluate((e) => e.scrollWidth <= e.clientWidth)

test('process without a connection, then with the controls above it', async ({ page }) => {
  const { admin } = await start(page, { path: `${PROCESS}/camera` })
  // Nothing to operate, so the process is open.
  await expect(inProcess(page, 'Restart process')).toBeVisible({ timeout: 15000 })
  await expect(process_(page)).toContainText('Started')
  await shot(page, 'module-admin')

  // Connecting leads back here, now with the process folded up below the controls.
  await connect(page)
  await expect(widget(page)).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`${PROCESS}/camera$`))
  await expect(head(page)).toHaveAttribute('aria-expanded', 'false')
  await expect(inProcess(page, 'Stop process')).toHaveCount(0)
  await expect(head(page)).toContainText(/running, up .* · mn1/)
  expect(await fits(page)).toBe(true)
  await shot(page, 'module-both')

  // Coming from the list it is folded up.
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByTestId('modules-list').getByRole('button').filter({ hasText: 'camera' }).click()
  await expect(widget(page)).toBeVisible()
  await expect(head(page)).toHaveAttribute('aria-expanded', 'false')

  // Stop and restart need two taps and say what they are for.
  await head(page).click()
  await inProcess(page, 'Stop process').click()
  await shot(page, 'module-open')
  expect(admin.actions).toEqual([])
  await inProcess(page, 'Tap again to stop the process').click()
  await expect(process_(page)).toContainText('Done.')
  expect(admin.actions).toHaveLength(1)
  expect(admin.actions[0]).toContain('stop')
})

test('restart: the controls go and come back, the page stays', async ({ page }) => {
  const { admin, xmpp } = await start(page)
  await connect(page)
  await page.getByTestId('modules-list').getByRole('button').filter({ hasText: 'camera' }).click()
  await expect(widget(page)).toBeVisible()
  await head(page).click()
  await inProcess(page, 'Restart process').click()
  await inProcess(page, 'Tap again to restart the process').click()
  admin.hosts.mn1![1]!.stats = { uptime_seconds: 3 }
  xmpp.leave('camera')
  await expect(widget(page)).toHaveCount(0)
  await expect(controls(page)).toContainText(/on XMPP/)
  await expect(inProcess(page, 'Restart process')).toBeVisible()
  // Not a lost connection.
  await expect(page.getByText('The connection was lost')).toHaveCount(0)
  xmpp.enter('camera')
  await expect(widget(page)).toBeVisible()
})

test('a stopped process, one without a module, and the menu', async ({ page }) => {
  await start(page)
  await connect(page)
  await page.getByTestId('modules-list').getByRole('button').filter({ hasText: 'eaf' }).click()
  await expect(controls(page)).toContainText('The process is not running, so there are no controls.')
  await expect(inProcess(page, 'Start process')).toBeVisible()
  await page.getByLabel('Module', { exact: true }).selectOption('guest')
  await expect(page).toHaveURL(new RegExp(`/xmpp/${SITE}/account/guest$`))
  await expect(process_(page)).toContainText('Admin does not know this module.')
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/xmpp/${SITE}$`))
})

for (const state of ['down', 'hang', 401, 403] as const) {
  test(`web-admin ${state} while operating: the controls stay`, async ({ page }) => {
    test.setTimeout(60_000)
    const { admin } = await start(page)
    await connect(page)
    await page.getByTestId('modules-list').getByRole('button').filter({ hasText: 'telescope' }).click()
    const tag = () => controls(page).locator('[data-kept]')
    await expect(head(page)).toBeVisible()
    await expect(controls(page).locator('> div').first()).toBeVisible()
    // The same element all the time: nothing typed in there gets lost.
    await controls(page).locator('> div').first().evaluate((e) => e.setAttribute('data-kept', ''))
    admin.state = state
    const text = { down: "Admin can't be read right now", hang: "Admin can't be read right now", 401: 'Sign in to see and control the process.', 403: 'Your account has no admin access at North.' }[state]
    await expect(process_(page)).toContainText(text, { timeout: 40000 })
    await expect(tag()).toBeVisible()
    if (state === 'down') {
      await head(page).click()
      await expect(inProcess(page, 'Stop process')).toBeDisabled()
      await shot(page, 'module-admin-down')
      admin.state = 200
      await expect(inProcess(page, 'Stop process')).toBeEnabled({ timeout: 30000 })
    }
  })
}

test('XMPP lost while operating: it says so, the process stays usable, then the controls come back', async ({ page }) => {
  const { xmpp } = await start(page)
  await connect(page)
  await page.getByTestId('modules-list').getByRole('button').filter({ hasText: 'camera' }).click()
  await expect(widget(page)).toBeVisible()
  xmpp.refuse()
  xmpp.drop()
  await expect(page.getByText('The connection was lost. A command sent just before may still have been carried out.')).toBeVisible()
  await expect(card(page).getByRole('alert')).toBeVisible({ timeout: 10000 })
  await expect(inProcess(page, 'Restart process')).toBeEnabled()
  await expect(process_(page)).toContainText('Started')
  await shot(page, 'module-xmpp-lost')
  xmpp.accept()
  await connect(page)
  await expect(widget(page)).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`${PROCESS}/camera$`))
})

test('XMPP hangs: the process is usable meanwhile', async ({ page }) => {
  await start(page, { path: `${PROCESS}/camera`, xmpp: (x) => x.hang() })
  await expect(inProcess(page, 'Restart process')).toBeEnabled({ timeout: 15000 })
  await expect(card(page)).toBeVisible()
})

test('opened by its account with web-admin down: the controls', async ({ page }) => {
  await start(page, { admin: { state: 'down' } })
  await connect(page)
  await page.getByTestId('modules-list').getByRole('button').filter({ hasText: 'camera' }).click()
  await expect(page).toHaveURL(new RegExp(`/account/camera$`))
  await expect(widget(page)).toBeVisible()
  await expect(process_(page)).toContainText('Admin is not available at North right now.')
})

test('opened by its process with web-admin down: no false claim about the module', async ({ page }) => {
  await start(page, { admin: { state: 'down' } })
  await connect(page)
  await expect(page.getByTestId('modules-list')).toContainText('camera')
  await page.evaluate(`history.pushState({}, '', '${PROCESS}/camera'); dispatchEvent(new PopStateEvent('popstate', { state: {} }))`)
  await expect(controls(page)).toContainText('Without admin the app cannot tell which module this is.')
  await expect(controls(page)).not.toContainText('Not seen')
})

test('the old addresses lead here', async ({ page }) => {
  await start(page, { path: `/admin/${SITE}` })
  await expect(page).toHaveURL(new RegExp(`/xmpp/${SITE}$`))
  await page.goto(`/admin/${SITE}/mn1/camera`)
  await expect(page).toHaveURL(new RegExp(`${PROCESS}/camera$`))
  await page.goto(`/module/telescope-mn@${SITE}/telescope`)
  await expect(page).toHaveURL(new RegExp(`/xmpp/${SITE}/account/telescope-mn/telescope$`))
  await expect(page.getByLabel('Module', { exact: true }).locator('option:checked')).toHaveText('telescope', { timeout: 15000 })
})

test('the web version keeps its admin pages', async ({ page }) => {
  await start(page, { path: `/admin/${SITE}`, web: true })
  await expect(page).toHaveURL(new RegExp(`/admin/${SITE}$`))
  await page.getByText('camera').first().click({ timeout: 15000 })
  await expect(page).toHaveURL(new RegExp(`/admin/${SITE}/mn1/camera$`))
  await expect(page.getByRole('button', { name: 'Restart', exact: true })).toBeVisible()
  await expect(page.getByText('Started')).toBeVisible()
})

test('on a tablet', async ({ page }) => {
  await start(page)
  await page.setViewportSize({ width: 1180, height: 820 })
  await connect(page)
  await expect(page.getByTestId('modules-list')).toContainText('guest')
  await shot(page, 'list-tablet')
  await page.getByTestId('modules-list').getByRole('button').filter({ hasText: 'camera' }).click()
  await expect(widget(page)).toBeVisible()
  expect(await fits(page)).toBe(true)
  await shot(page, 'module-tablet')
})

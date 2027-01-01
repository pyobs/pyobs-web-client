import { test, expect, XMPP_TEST_JID, XMPP_TEST_PASSWORD } from './fixtures'

// A saved login from before profiles. Seeded only once, so a reload doesn't restore it. The start migrates
// it to a site with an XMPP login.
async function seedRecentLogin(page: import('@playwright/test').Page, jid: string) {
  await page.addInitScript((value) => {
    if (!localStorage.getItem('pyobs_site_list')) localStorage.setItem('pyobs_recent_logins', value)
  }, JSON.stringify([{ jid, label: 'Seeded telescope' }]))
}

test('a saved login from before profiles shows up as an XMPP login under its site', async ({ page }) => {
  await seedRecentLogin(page, 'someone@example.org')
  await page.goto('/')
  // The label is on the site and on its login.
  await expect(page.getByText('Seeded telescope').first()).toBeVisible()
  await expect(page.getByText('someone@example.org')).toBeVisible()

  // The site is there too, named by its domain, with the login underneath.
  await expect(page.getByTestId('site-example.org')).toContainText('someone@example.org')
  await page.getByTitle('Login settings').click()
  await expect(page.getByText('Telescope control as someone@example.org')).toBeVisible()
})

test('login works from a migrated XMPP login', async ({ page }) => {
  test.skip(!XMPP_TEST_JID || !XMPP_TEST_PASSWORD, 'XMPP_TEST_JID / XMPP_TEST_PASSWORD not set')
  await seedRecentLogin(page, XMPP_TEST_JID!)
  await page.goto('/')
  await page.getByText('Seeded telescope').last().click()
  await page.getByPlaceholder('••••••••').fill(XMPP_TEST_PASSWORD!)
  await page.getByRole('button', { name: /connect/i }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20000 })
})

test('a site file fills in services and the site name', async ({ page }) => {
  await page.route('https://site.example/.well-known/pyobs.json', (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: {
        version: 1,
        name: 'Site telescope',
        xmpp: { websocket: 'wss://site.example/ws' },
        services: [{ type: 'portal', url: 'https://observe.site.example/' }],
      },
    }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Add a site' }).first().click()
  const jid = page.getByPlaceholder('monet.example.com or user@monet.example.com')
  await jid.fill('someone@site.example')
  await jid.blur()
  await expect(page.getByText('Found Site telescope')).toBeVisible()
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText('Site telescope').first()).toBeVisible()

  await page.getByTitle('Login settings').click()
  await expect(page.getByText('https://observe.site.example/')).toBeVisible()
  await expect(page.getByText('Address from the site: wss://site.example/ws')).toBeVisible()
})

test('a site can be added by domain, without any XMPP login', async ({ page }) => {
  await page.route('https://site.example/.well-known/pyobs.json', (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { version: 1, name: 'Site telescope', services: [{ type: 'portal', url: 'https://observe.site.example/' }] },
    }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Add a site' }).first().click()
  const entry = page.getByPlaceholder('monet.example.com or user@monet.example.com')
  await entry.fill('site.example')
  await entry.blur()
  await page.getByRole('button', { name: 'Add', exact: true }).click()

  const site = page.getByTestId('site-site.example')
  await expect(site).toContainText('Site telescope')
  // No login yet: the site offers to add one, and there is nothing to sign in with.
  await expect(site.getByRole('button', { name: 'Add XMPP login' })).toBeVisible()
  await expect(site.getByTitle('Login settings')).toHaveCount(0)

  // The username is enough there.
  await site.getByRole('button', { name: 'Add XMPP login' }).click()
  await expect(page.getByText('New XMPP login')).toBeVisible()
  await expect(page.getByTestId('login-domain')).toHaveText('@site.example')
  const add = page.getByRole('button', { name: 'Add', exact: true })
  await expect(add).toBeDisabled()
  await page.getByLabel('Username, or full JID').fill('someone')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/add-login.png` })
  await add.click()
  await expect(site).toContainText('someone@site.example')
  // Not the next time, for a new site.
  await page.getByRole('button', { name: 'Add a site' }).first().click()
  await expect(page.getByTestId('login-domain')).toHaveCount(0)
  await expect(entry).toHaveValue('')
})

test('removing a site takes its XMPP login with it', async ({ page }) => {
  await seedRecentLogin(page, 'someone@example.org')
  await page.goto('/')
  await page.getByTitle('Site settings').click()
  await page.getByTestId('remove-site').click()
  await page.getByTestId('remove-site').click()
  await expect(page.getByText('No sites yet.')).toBeVisible()
})

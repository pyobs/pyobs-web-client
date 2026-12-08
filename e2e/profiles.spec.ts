import { test, expect, XMPP_TEST_JID, XMPP_TEST_PASSWORD } from './fixtures'

// A saved login from before profiles. Seeded only once, so a reload doesn't restore it.
async function seedRecentLogin(page: import('@playwright/test').Page, jid: string) {
  await page.addInitScript((value) => {
    if (!localStorage.getItem('pyobs_profiles')) localStorage.setItem('pyobs_recent_logins', value)
  }, JSON.stringify([{ jid, label: 'Seeded telescope' }]))
}

test('a saved login from before profiles shows up as a profile', async ({ page }) => {
  await seedRecentLogin(page, 'someone@example.org')
  await page.goto('/')
  await expect(page.getByText('Seeded telescope')).toBeVisible()
  await expect(page.getByText('someone@example.org')).toBeVisible()

  await page.getByTitle('Edit profile').click()
  await expect(page.getByText('Telescope control as someone@example.org')).toBeVisible()
})

test('login works from a migrated profile', async ({ page }) => {
  test.skip(!XMPP_TEST_JID || !XMPP_TEST_PASSWORD, 'XMPP_TEST_JID / XMPP_TEST_PASSWORD not set')
  await seedRecentLogin(page, XMPP_TEST_JID!)
  await page.goto('/')
  await page.getByText('Seeded telescope').click()
  await page.getByPlaceholder('••••••••').fill(XMPP_TEST_PASSWORD!)
  await page.getByRole('button', { name: /connect/i }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20000 })
})

test('a site file fills in services and the profile name', async ({ page }) => {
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
  await page.getByRole('button', { name: 'Add a profile' }).first().click()
  const jid = page.getByPlaceholder('user@xmpp.example.com')
  await jid.fill('someone@site.example')
  await jid.blur()
  await expect(page.getByText('Found Site telescope')).toBeVisible()
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText('Site telescope')).toBeVisible()

  await page.getByTitle('Edit profile').click()
  await expect(page.getByText('https://observe.site.example/')).toBeVisible()
  await expect(page.getByText('Address from the site: wss://site.example/ws')).toBeVisible()
})

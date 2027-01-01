import { test, expect, type Page } from '@playwright/test'
import { CORS, KEYCLOAK, mockKeycloak } from './keycloakMock'
import { mockXmpp } from './xmppMock'

// The settings of the notifications from two portals, one that can send them, one that is too old, and from the modules of a site.
// Everything is mocked.

const SITE = 'monet.saao.ac.za'
const OLD = 'old.monet.uni-goettingen.de'
const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })))

async function mock(page: Page) {
  const portal = {
    refuse: false,
    changes: [] as unknown[],
    settings: {
      available: true,
      events: { started: false, completed: true, failed: true, aborted: true },
      projects: [
        { code: 'ecl', name: 'Eclipse timing', muted: false },
        { code: 'long', name: 'A project with a name that is much too long for one line on a phone', muted: true },
      ],
    },
  }
  await page.addInitScript((sites) => {
    localStorage.setItem('pyobs_app_features', '1')
    if (!localStorage.getItem('pyobs_site_list')) localStorage.setItem('pyobs_site_list', JSON.stringify(sites.map((domain) => ({ domain }))))
  }, [SITE, OLD])
  await mockKeycloak(page)
  await page.route(new RegExp(`https://([a-z]+\\.)*(${SITE.replace(/\./g, '\\.')}|monet\\.uni-goettingen\\.de)/`), (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.hostname.startsWith('auth.')) return route.fallback()
    const send = (json: unknown, status = 200) => route.fulfill({ status, headers: CORS, json: json as object })
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const old = url.hostname.endsWith(OLD)
    if (url.pathname.endsWith('/pyobs.json')) {
      const domain = old ? OLD : SITE
      return send({ version: 1, name: old ? 'Old site' : 'MONET South', keycloak: KEYCLOAK, xmpp: { domain, websocket: `wss://${domain}/ws` }, services: [{ type: 'portal', url: `https://observe.${domain}/`, api: `https://observe.${domain}/api/` }] })
    }
    if (url.pathname.endsWith('/notifications/') && !old) {
      if (request.method() === 'GET') return send(portal.settings)
      if (portal.refuse) return send({ detail: 'no' }, 500)
      const body = request.postDataJSON() as { events?: object; muted?: string[] }
      portal.changes.push(body)
      portal.settings = {
        ...portal.settings,
        events: { ...portal.settings.events, ...body.events },
        projects: portal.settings.projects.map((p) => (body.muted ? { ...p, muted: body.muted.includes(p.code) } : p)),
      }
      return send(portal.settings)
    }
    if (url.pathname.endsWith('/me/')) return send({ username: 'o', is_superuser: false })
    if (/\/(observations|tasks|projects)\//.test(url.pathname)) return send({ count: 0, next: null, previous: null, results: [] })
    return send({ detail: 'Not found.' }, 404)
  })
  return portal
}

for (const viewport of [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
]) {
  test(`choose what to be told about on a ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const portal = await mock(page)
    await page.goto('/account?returnTo=/hub')
    await page.getByRole('button', { name: 'Sign in' }).click()
    const yes = page.getByTestId('login-server-yes')
    await expect(yes.or(page.getByTestId('account-notifications'))).toBeVisible({ timeout: 15000 })
    if (await yes.isVisible()) await yes.click()
    await expect(page).toHaveURL(/\/hub$/, { timeout: 15000 })

    await page.getByTestId('account-notifications').click()
    await expect(page).toHaveURL(/\/notifications$/)
    const site = page.getByTestId(`notifications-${SITE}`)
    await expect(site.getByRole('heading', { name: 'MONET South' })).toBeVisible()
    // It can't send any, and says so.
    await expect(page.getByTestId(`notifications-${OLD}`)).toContainText("Old site")
    await expect(page.getByTestId(`notifications-${OLD}`)).toContainText("can't send notifications yet")
    await expect(page.getByTestId(`notifications-site-${OLD}`)).toHaveCount(0)
    await expect(page.getByTestId('notifications-modules')).toHaveCount(0)
    await expect(site.getByLabel('Started')).not.toBeChecked()
    await expect(site.getByLabel('Failed')).toBeChecked()
    await expect(site.getByLabel(/much too long/)).not.toBeChecked()
    await shot(page, `notifications-${viewport.name}`)
    expect(await page.evaluate<boolean>('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true)

    await site.getByLabel('Started').check()
    await expect.poll(() => portal.changes).toEqual([{ events: { started: true } }])
    await expect(site.getByLabel('Eclipse timing')).toBeEnabled()
    await site.getByLabel('Eclipse timing').uncheck()
    await expect.poll(() => portal.changes[1]).toEqual({ muted: ['ecl', 'long'] })

    // The switches of this app: the choices stay, and the portal keeps them.
    const changes = portal.changes.length
    await page.getByTestId(`notifications-site-${SITE}`).uncheck()
    await expect(site.getByLabel('Started')).toHaveCount(0)
    await shot(page, `switch-site-${viewport.name}`)
    await page.getByTestId(`notifications-site-${SITE}`).check()
    await expect(site.getByLabel('Started')).toBeChecked()
    await page.getByTestId('notifications-all').uncheck()
    await expect(site.getByLabel('Started')).toBeDisabled()
    await expect(page.getByTestId(`notifications-site-${SITE}`)).toBeDisabled()
    await expect(site.getByLabel('Started')).toBeChecked()
    await shot(page, `switch-all-${viewport.name}`)
    await page.reload()
    await expect(page.getByTestId('notifications-all')).not.toBeChecked({ timeout: 15000 })
    await page.getByTestId('notifications-all').check()
    await expect(site.getByLabel('Started')).toBeEnabled()
    expect(portal.changes).toHaveLength(changes)

    portal.refuse = true
    await expect(site.getByLabel('Completed')).toBeEnabled()
    await site.getByLabel('Completed').click()
    await expect(page.getByTestId('notifications-not-saved')).toBeVisible()
    await expect(site.getByLabel('Completed')).toBeChecked()
    await page.getByRole('button', { name: 'Back' }).click()
    await expect(page).toHaveURL(/\/hub$/)
  })
}

const JID = `tim@${SITE}`
const PUSH =
  '<interface xmlns="urn:pyobs:interface:IPushNotifications:2" name="IPushNotifications">' +
  '<types><enum name="PushNotificationType"><value>module_error</value><value>log_error</value><value>log_critical</value></enum></types>' +
  '<command name="get_push_preferences"/><command name="set_push_preferences"><parameter name="types" type="array&lt;enum(PushNotificationType)&gt;"/></command></interface>'

// A PushNotifier that keeps what each login has chosen. `saved`: what the phone read before.
async function withModules(page: Page, options: { password?: string; jids?: string[]; saved?: string[] } = {}) {
  await page.setViewportSize({ width: 390, height: 844 })
  await mock(page)
  const jids = options.jids ?? [JID]
  const chosen: Record<string, string[]> = Object.fromEntries(jids.map((j) => [j, ['log_error']]))
  const xmpp = await mockXmpp(page, SITE, { pushnotifier: [PUSH] })
  xmpp.rpc = (user, method, text) => {
    if (method === 'set_push_preferences') chosen[user] = ['module_error', 'log_error', 'log_critical'].filter((t) => text.includes(`>${t}<`))
    return method === 'get_push_preferences' ? `<items>${chosen[user]!.map((t) => `<item><string>${t}</string></item>`).join('')}</items>` : ''
  }
  await page.addInitScript(
    ([logins, saved, password]) => {
      localStorage.setItem('pyobs_keycloak_used', '1')
      localStorage.setItem('pyobs_xmpp_logins', JSON.stringify(logins.map((jid) => ({ jid }))))
      if (!localStorage.getItem('pyobs_push_preferences')) localStorage.setItem('pyobs_push_preferences', JSON.stringify({ [logins[0]!]: saved }))
      if (password) logins.forEach((jid) => localStorage.setItem(`capacitor-storage_pw:${jid}`, JSON.stringify(password)))
    },
    [jids, options.saved ?? ['log_critical'], options.password ?? ''] as const,
  )
  await page.goto('/notifications')
  const part = page.getByTestId(`notifications-${SITE}`).getByTestId('notifications-modules')
  await expect(part).toBeVisible({ timeout: 15000 })
  return { part, chosen }
}

test('the errors of the modules: connects with one tap, stays on the page', async ({ page }) => {
  const { part, chosen } = await withModules(page, { password: 'right' })
  // What was read last, until there is a connection.
  await expect(part.getByLabel('Critical errors in the log')).toBeChecked()
  await expect(part.getByLabel('Critical errors in the log')).toBeDisabled()
  await expect(page.getByTestId(`notifications-${SITE}`).getByLabel('Failed')).toBeChecked()
  await shot(page, 'modules-before')

  // A tap anywhere connects, also on a switch. It doesn't change that one.
  const box = (await part.getByLabel('A module has an error').boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(part.getByLabel('Errors in the log', { exact: true })).toBeEnabled()
  await expect(part.getByLabel('Errors in the log', { exact: true })).toBeChecked()
  await expect(part.getByLabel('Critical errors in the log')).not.toBeChecked()
  await expect(part.getByLabel('A module has an error')).not.toBeChecked()
  expect(chosen[JID]).toEqual(['log_error'])
  await expect(part.getByRole('button')).toHaveCount(0)
  await expect(part).toContainText('Connected')
  await expect(page).toHaveURL(/\/notifications$/)
  await shot(page, 'modules-after')

  await part.getByLabel('A module has an error').check()
  await expect.poll(() => chosen[JID]).toEqual(['module_error', 'log_error'])
})

test('errors of a site that is switched off without a connection still come, and the page says so', async ({ page }) => {
  await withModules(page, { password: 'right' })
  const site = page.getByTestId(`notifications-${SITE}`)
  await page.getByTestId(`notifications-site-${SITE}`).uncheck()
  await expect(site).toContainText('They still come to this app.')
  await expect(site.getByRole('button', { name: 'Tap to stop them' })).toBeVisible()
  await expect(site.getByLabel('Critical errors in the log')).toHaveCount(0)
  await shot(page, 'switch-modules')
})

test('says if the errors do not come because the phone was not registered again', async ({ page }) => {
  await page.addInitScript((jid) => localStorage.setItem('pyobs_push_modules', JSON.stringify({ [jid]: { token: 't', on: false } })), JID)
  const { part } = await withModules(page, { password: 'right' })
  await expect(part).toContainText("They don't come to this app at the moment.")
  await shot(page, 'switch-silent')
})

test('a site this app never connected to offers that', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pyobs_push_preferences', '{}'))
  const { part } = await withModules(page, { password: 'right' })
  await expect(part).toContainText('Tap to see and change them')
  await shot(page, 'never-connected')
  await part.getByRole('button', { name: 'Tap to see' }).click()
  await expect(part.getByLabel('Errors in the log', { exact: true })).toBeChecked()
})

test('says nothing about errors that nobody selected', async ({ page }) => {
  await page.addInitScript((jid) => localStorage.setItem('pyobs_push_modules', JSON.stringify({ [jid]: { token: '', on: true } })), JID)
  const { part } = await withModules(page, { password: 'right', saved: [] })
  await expect(part).toContainText('Tap to change')
  await expect(part).not.toContainText("They don't come")
  await page.getByTestId(`notifications-site-${SITE}`).uncheck()
  await expect(page.getByTestId('notifications-modules')).toHaveCount(0)
})

test('a wrong saved password says so, the right one leads back to the page', async ({ page }) => {
  const { part } = await withModules(page, { password: 'old' })
  await part.getByRole('button', { name: 'Tap to change' }).click()
  await expect(part.getByRole('alert')).toBeVisible()
  await expect(page).toHaveURL(/\/notifications$/)
  await shot(page, 'modules-failed')
  // The saved one is tried once more on the login screen, which then asks.
  await part.getByRole('button', { name: 'Enter password' }).click()
  await expect(page.locator('.alert-danger')).toBeVisible()
  await page.locator('input[type=password]').fill('right')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/notifications$/)
  await expect(part.getByLabel('Errors in the log', { exact: true })).toBeEnabled()
})

test('without a saved password it is asked for', async ({ page }) => {
  const { part } = await withModules(page)
  await part.getByRole('button', { name: 'Tap to change' }).click()
  await page.locator('input[type=password]').fill('right')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/notifications$/)
  await expect(part.getByLabel('Errors in the log', { exact: true })).toBeEnabled()
})

test('two logins at a site have a choice each', async ({ page }) => {
  const other = `admin@${SITE}`
  const { part, chosen } = await withModules(page, { password: 'right', jids: [JID, other] })
  const [mine, admin] = [JID, other].map((jid) => part.getByTestId(`module-login-${jid}`))
  const order = () => part.locator('[data-testid^=module-login]').evaluateAll((all) => all.map((e) => e.getAttribute('data-testid')))
  const before = await order()
  await mine!.getByRole('button', { name: 'Tap to change' }).click()
  await expect(mine!.getByLabel('A module has an error')).toBeEnabled()
  await admin!.getByRole('button', { name: 'disconnects the other login' }).click()
  await admin!.getByLabel('A module has an error').check()
  await expect.poll(() => chosen).toEqual({ [JID]: ['log_error'], [other]: ['module_error', 'log_error'] })
  await expect(mine!.getByLabel('A module has an error')).toBeDisabled()
  expect(await order()).toEqual(before)
  await shot(page, 'modules-two')
})

test('connecting to another site keeps the sites in place, and marks the connected one', async ({ page }) => {
  const other = await mockXmpp(page, OLD, { pushnotifier: [PUSH] })
  other.rpc = (_, method) => (method === 'get_push_preferences' ? '<items><item><string>log_error</string></item></items>' : '')
  const { part } = await withModules(page, { password: 'right', jids: [JID, `tim@${OLD}`] })
  // Too small for both sites.
  await page.setViewportSize({ width: 390, height: 500 })
  const first = page.getByTestId(`notifications-${SITE}`)
  const second = page.getByTestId(`notifications-${OLD}`)
  const order = () => page.locator('fieldset.site').evaluateAll((all) => all.map((e) => e.getAttribute('data-testid')))
  await part.getByRole('button', { name: 'Tap to change' }).click()
  await expect(part.getByLabel('Errors in the log', { exact: true })).toBeEnabled()
  await expect(first.getByTestId('notifications-connected')).toBeVisible()
  const before = await order()

  const connect = second.getByRole('button', { name: 'disconnects the other site' })
  await connect.scrollIntoViewIfNeeded()
  const top = (await second.boundingBox())!.y
  const height = (await first.boundingBox())!.height
  await shot(page, 'other-before')
  await connect.click()
  await expect(second.getByLabel('Errors in the log', { exact: true })).toBeEnabled()
  await expect(second.getByTestId('notifications-connected')).toBeVisible()
  await expect(page.getByTestId('notifications-connected')).toHaveCount(1)
  await shot(page, 'other-after')
  expect(await order()).toEqual(before)
  expect((await first.boundingBox())!.height).toBe(height)
  expect((await second.boundingBox())!.y).toBe(top)
})

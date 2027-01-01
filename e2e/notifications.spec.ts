import { test, expect, type Page } from '@playwright/test'
import { CORS, KEYCLOAK, mockKeycloak } from './keycloakMock'

// The settings of the notifications from two portals: one that can send them, one that is too old. Everything is mocked.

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
      return send({ version: 1, name: old ? 'Old site' : 'MONET South', keycloak: KEYCLOAK, services: [{ type: 'portal', url: `https://observe.${domain}/`, api: `https://observe.${domain}/api/` }] })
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
    await expect(page.getByTestId(`notifications-${OLD}`)).toHaveCount(0)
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

    portal.refuse = true
    await expect(site.getByLabel('Completed')).toBeEnabled()
    await site.getByLabel('Completed').click()
    await expect(page.getByTestId('notifications-not-saved')).toBeVisible()
    await expect(site.getByLabel('Completed')).toBeChecked()
    await page.getByRole('button', { name: 'Back' }).click()
    await expect(page).toHaveURL(/\/hub$/)
  })
}

import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { CORS, KEYCLOAK, mockKeycloak } from './keycloakMock'

// The webcams of a site with a mocked site file and mocked images. Needs no XMPP server.

const SITE = 'monet.saao.ac.za'
const CAMS = `https://${SITE}/webcams/`
const NOW = new Date('2026-12-24T01:22:00Z')

// SHOTS: a folder with real images (`inside.jpg`, `allsky.jpg`), for screenshots.
const picture = (name: string, width: number, height: number) =>
  process.env.SHOTS
    ? { contentType: 'image/jpeg', body: readFileSync(`${process.env.SHOTS}/${name}.jpg`) }
    : { contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="teal"/></svg>` }

type Mock = { asked: Record<string, number>; auth: (string | undefined)[]; down: Set<string> }

// `signedIn`: as for somebody who has signed in before. The page then loads twice (silent login), which also asks the
// cameras twice. The webcams themselves need no login.
async function mockSite(page: Page, { webcams = true, signedIn = false } = {}): Promise<Mock> {
  const mock: Mock = { asked: { inside: 0, allsky: 0 }, auth: [], down: new Set() }
  await page.clock.install({ time: NOW })
  await page.addInitScript(([domain, used]) => {
    if (used) localStorage.setItem('pyobs_keycloak_used', '1')
    localStorage.setItem('pyobs_app_features', '1')
    if (!localStorage.getItem('pyobs_profiles')) {
      localStorage.setItem('pyobs_profiles', JSON.stringify([{ id: 'p', label: 'MONET', domain, xmpp: { jid: `tim@${domain}` }, services: {} }]))
    }
  }, [SITE, signedIn ? '1' : ''])
  await mockKeycloak(page)
  const services: object[] = [
    { type: 'admin', url: `https://admin.${SITE}/`, api: `https://admin.${SITE}/api/` },
    { type: 'portal', url: `https://portal.${SITE}/`, api: `https://portal.${SITE}/api/` },
  ]
  if (webcams) {
    services.push({ type: 'webcam', name: 'Inside', url: `${CAMS}inside`, interval: 30 }, { type: 'webcam', name: 'All sky', url: `${CAMS}allsky`, interval: 60 })
  }
  await page.route(`https://${SITE}/.well-known/pyobs.json`, (route) => route.fulfill({ headers: CORS, json: { version: 1, name: 'MONET North', keycloak: KEYCLOAK, services } }))
  for (const name of ['admin', 'portal']) {
    await page.route(`https://${name}.${SITE}/api/**`, (route) => route.fulfill({ status: route.request().method() === 'OPTIONS' ? 204 : 404, headers: CORS, json: {} }))
  }
  await page.route(`${CAMS}**`, (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop()!
    mock.asked[name]!++
    mock.auth.push(route.request().headers()['authorization'])
    if (mock.down.has(name)) return route.fulfill({ status: 504, body: 'no' })
    return route.fulfill(name === 'inside' ? picture(name, 640, 480) : picture(name, 1776, 1776))
  })
  return mock
}

const cam = (page: Page, name: string) => page.getByRole('region', { name })
const imageOf = (page: Page, name: string) => cam(page, name).getByRole('img', { name })
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
}

test('the webcams open from the site card and refresh by interval and button', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  const mock = await mockSite(page, { signedIn: true })
  await page.goto('/hub')
  const button = page.getByTestId('hub-webcams')
  await expect(button).toBeVisible({ timeout: 15000 })
  await shot(page, 'card')
  const edge = await page.getByTestId(`hub-card-${SITE}`).boundingBox()
  for (const b of await page.getByTestId(`hub-card-${SITE}`).getByRole('button').all()) {
    const box = (await b.boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(edge!.x + edge!.width)
  }
  await button.click()
  await expect(imageOf(page, 'Inside')).toBeVisible()
  await expect(imageOf(page, 'All sky')).toBeVisible()
  expect(mock.asked).toEqual({ inside: 1, allsky: 1 })
  expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true)
  await expect(cam(page, 'All sky')).toContainText('every 1 min')
  await shot(page, 'phone')

  await page.clock.runFor(31_000)
  await expect.poll(() => mock.asked.inside).toBe(2)
  expect(mock.asked.allsky).toBe(1)
  await page.clock.runFor(31_000)
  await expect.poll(() => mock.asked.allsky).toBe(2)

  await page.getByTestId('webcam-interval').selectOption({ label: 'Off' })
  const before = { ...mock.asked }
  await page.clock.runFor(300_000)
  expect(mock.asked).toEqual(before)
  await expect(cam(page, 'Inside').getByTestId('webcam-age')).toHaveText('5 min ago')
  await page.getByTestId('webcam-refresh').click()
  await expect.poll(() => mock.asked).toEqual({ inside: before.inside! + 1, allsky: before.allsky! + 1 })
  await expect(cam(page, 'Inside').getByTestId('webcam-age')).toHaveText(/^\d s ago$/)
  // remembered
  await page.reload()
  await expect(page.getByTestId('webcam-interval')).toHaveValue('0')
  // public images: no login token goes to them
  expect(mock.auth.every((a) => a === undefined)).toBe(true)
})

test('a camera without an answer keeps its last image and leaves the other alone', async ({ page }) => {
  const mock = await mockSite(page)
  await page.goto(`/webcams/${SITE}`)
  await expect(imageOf(page, 'Inside')).toBeVisible()
  mock.down.add('inside')
  await page.getByTestId('webcam-refresh').click()
  await expect.poll(() => mock.asked.inside).toBe(2)
  // once more after 2 s, then it says so
  await page.clock.runFor(2_500)
  await expect.poll(() => mock.asked.inside).toBe(3)
  await expect(cam(page, 'Inside').getByTestId('webcam-failed')).toBeVisible()
  await expect(imageOf(page, 'Inside')).toBeVisible()
  await expect(cam(page, 'All sky').getByTestId('webcam-failed')).toHaveCount(0)
  mock.down.clear()
  await page.getByTestId('webcam-refresh').click()
  await expect(cam(page, 'Inside').getByTestId('webcam-failed')).toHaveCount(0)
})

test('an image opens large, zooms, keeps the zoom on a refresh, and back closes it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const mock = await mockSite(page)
  await page.goto(`/webcams/${SITE}`)
  await expect(imageOf(page, 'All sky')).toBeVisible()
  await cam(page, 'All sky').getByTestId('webcam-box').click()
  const close = page.getByRole('button', { name: 'Close' })
  await expect(close).toBeVisible()
  const host = cam(page, 'All sky').getByTestId('webcam-host')
  await expect(host).toHaveAttribute('style', /scale\(1\)/)
  await cam(page, 'All sky').getByTestId('webcam-box').dblclick({ position: { x: 100, y: 400 } })
  await expect(host).toHaveAttribute('style', /scale\(3\)/)
  const zoomed = await host.getAttribute('style')
  await shot(page, 'zoom')
  await page.clock.runFor(61_000)
  await expect.poll(() => mock.asked.allsky).toBe(2)
  expect(await host.getAttribute('style')).toBe(zoomed)
  // dragging moves it, up to its edge
  await page.mouse.move(200, 400)
  await page.mouse.down()
  await page.mouse.move(150, 420, { steps: 3 })
  await page.mouse.up()
  expect(await host.getAttribute('style')).not.toBe(zoomed)
  await page.goBack()
  await expect(close).toHaveCount(0)
  await expect(imageOf(page, 'Inside')).toBeVisible()
  await cam(page, 'Inside').getByTestId('webcam-box').click()
  await close.click()
  await expect(close).toHaveCount(0)
  await expect(page).toHaveURL(/webcams\/[^?]*$/)
})

test('on a desktop the webcams are side by side', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockSite(page)
  await page.goto(`/webcams/${SITE}`)
  await expect(imageOf(page, 'All sky')).toBeVisible()
  await shot(page, 'desktop')
  const a = (await cam(page, 'Inside').boundingBox())!
  const b = (await cam(page, 'All sky').boundingBox())!
  expect(Math.abs(a.y - b.y)).toBeLessThan(2)
  expect(b.y + b.height).toBeLessThanOrEqual(800)
})

test('a site without webcams has no button', async ({ page }) => {
  await mockSite(page, { webcams: false, signedIn: true })
  await page.goto('/hub')
  await expect(page.getByTestId('hub-tasks')).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('hub-webcams')).toHaveCount(0)
  await page.goto(`/webcams/${SITE}`)
  await expect(page.getByTestId('webcam-none')).toHaveText('MONET North has no webcams.')
})

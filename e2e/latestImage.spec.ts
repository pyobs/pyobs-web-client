import { test, expect, type Page } from '@playwright/test'
import { CORS, KEYCLOAK, mockKeycloak } from './keycloakMock'

// The latest image on the overview of a site, with a mocked archive and image module. Needs no XMPP server.

const SITE = 'monet.saao.ac.za'
const ARCHIVE = 'https://archive.monet.uni-goettingen.de/'
const MODULE = `https://${SITE}/latest-image/`
const NOW = Date.parse('2026-11-10T22:00:00Z')
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="100%" height="100%" fill="teal"/></svg>'

type Mock = { id: number; type: string; status: number; empty: boolean; asked: URL[]; previews: { url: URL; auth: string | undefined }[] }
type ModuleMock = { id: string; type: string; time: string; status: number; asked: { file: string; auth: string | undefined }[] }

async function mockSite(page: Page, archive: object | null = { site: 'monets' }): Promise<Mock> {
  const mock: Mock = { id: 1, type: 'object', status: 200, empty: false, asked: [], previews: [] }
  await page.clock.install({ time: NOW })
  await page.addInitScript((domain) => {
    localStorage.setItem('pyobs_keycloak_used', '1')
    localStorage.setItem('pyobs_app_features', '1')
    localStorage.setItem('pyobs_profiles', JSON.stringify([{ id: 'p', label: 'MONET', domain, xmpp: { jid: `tim@${domain}` }, services: {} }]))
  }, SITE)
  await mockKeycloak(page)
  const services = [
    { type: 'admin', url: `https://admin.${SITE}/`, api: `https://admin.${SITE}/api/` },
    ...(archive ? [{ type: 'archive', url: ARCHIVE, api: ARCHIVE, ...archive }] : []),
  ]
  await page.route(`https://${SITE}/.well-known/pyobs.json`, (route) => route.fulfill({ headers: CORS, json: { version: 1, name: 'MONET South', keycloak: KEYCLOAK, services } }))
  await page.route(`https://admin.${SITE}/api/**`, (route) => route.fulfill({ status: route.request().method() === 'OPTIONS' ? 204 : 404, headers: CORS, json: {} }))
  await page.route(`${ARCHIVE}**`, (route) => {
    const url = new URL(route.request().url())
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (url.pathname.endsWith('/preview/')) mock.previews.push({ url, auth: route.request().headers()['authorization'] })
    else mock.asked.push(url)
    if (mock.status !== 200) return route.fulfill({ status: mock.status, headers: CORS, json: { detail: 'no' } })
    if (url.pathname.endsWith('/preview/')) return route.fulfill({ headers: CORS, contentType: 'image/svg+xml', body: SVG })
    const frame = { id: mock.id, basename: `monets_${mock.id}`, DATE_OBS: '2026-11-10T21:57:00', FILTER: 'V', OBJECT: `M${mock.id}`, EXPTIME: 60, OBSTYPE: mock.type }
    return route.fulfill({ headers: CORS, json: { count: mock.empty ? 0 : 1, results: mock.empty ? [] : [frame] } })
  })
  return mock
}
// The image module of the site. Called after mockSite, whose site file doesn't name it.
async function mockModule(page: Page, entry: object = {}, archive = true): Promise<ModuleMock> {
  const mock: ModuleMock = { id: 'aaa', type: 'object', time: '2026-11-10T21:59:00.000Z', status: 200, asked: [] }
  // without `admin` or `portal` a site has no overview
  const admin = { type: 'admin', url: `https://admin.${SITE}/`, api: `https://admin.${SITE}/api/` }
  const services = [admin, { type: 'image', url: MODULE, ...entry }, ...(archive ? [{ type: 'archive', url: ARCHIVE, api: ARCHIVE, site: 'monets' }] : [])]
  await page.route(`https://${SITE}/.well-known/pyobs.json`, (route) => route.fulfill({ headers: CORS, json: { version: 1, name: 'MONET South', keycloak: KEYCLOAK, services } }))
  await page.route(`${MODULE}**`, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const file = route.request().url().slice(MODULE.length)
    mock.asked.push({ file, auth: route.request().headers()['authorization'] })
    if (mock.status !== 200) return route.fulfill({ status: mock.status, headers: CORS, body: 'No image.' })
    if (file !== 'latest.json') return route.fulfill({ headers: CORS, contentType: 'image/svg+xml', body: SVG })
    return route.fulfill({ headers: CORS, json: { id: mock.id, type: mock.type, time: mock.time, object: `Module ${mock.id}`, filter: 'R', exposure: 30 } })
  })
  return mock
}
const block = (page: Page) => page.getByTestId('latest-image')
const picture = (page: Page) => block(page).getByRole('img')

for (const [name, width, height] of [['phone', 360, 740], ['desktop', 1280, 800]] as const) {
  test(`the latest image, a newer one after a minute, and large (${name})`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const mock = await mockSite(page)
    await page.goto(`/site/${SITE}`)
    await expect(picture(page)).toBeVisible({ timeout: 15000 })
    await expect(page.getByTestId('latest-image-title')).toHaveText('M1')
    await expect(block(page)).toContainText('V · 60 s')
    await expect(page.getByTestId('latest-image-age')).toHaveText('3 min ago')
    expect(mock.asked.at(-1)!.searchParams.get('SITE')).toBe('monets')
    expect(mock.previews.at(-1)!.auth).toMatch(/^Bearer /)
    expect(await picture(page).evaluate((img) => (img as unknown as { naturalWidth: number }).naturalWidth)).toBe(800)
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true)
    // next to the status lines where there is room, below them otherwise
    const [lines, image] = [(await page.locator('.lines').boundingBox())!, (await block(page).boundingBox())!]
    if (name === 'desktop') {
      expect(image.x).toBeGreaterThan(lines.x + lines.width)
      expect(Math.abs(image.y - lines.y)).toBeLessThan(2)
    } else expect(image.y).toBeGreaterThan(lines.y + lines.height)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/latest-${name}.png` })

    // the same frame isn't loaded again, a newer one is
    const loaded = mock.previews.length
    await page.getByRole('button', { name: 'Refresh' }).click()
    const asked = mock.asked.length
    await page.clock.runFor(61_000)
    await expect.poll(() => mock.asked.length).toBeGreaterThan(asked)
    expect(mock.previews).toHaveLength(loaded)
    mock.id = 2
    await page.clock.runFor(61_000)
    await expect(page.getByTestId('latest-image-title')).toHaveText('M2')

    const box = page.getByTestId('latest-image-box')
    await box.click()
    const close = page.getByRole('button', { name: 'Close' })
    await expect(close).toBeVisible()
    expect((await box.boundingBox())!.width).toBe(width)
    await box.dblclick({ position: { x: width / 2, y: height / 2 } })
    await expect(picture(page)).toHaveAttribute('style', /scale\(3\)/)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/latest-${name}-large.png` })
    await page.goBack()
    await expect(close).toHaveCount(0)
    await expect(picture(page)).toBeVisible()
  })
}

test('an archive that stops answering is said, the last image stays', async ({ page }) => {
  const mock = await mockSite(page)
  await page.goto(`/site/${SITE}`)
  await expect(picture(page)).toBeVisible({ timeout: 15000 })
  mock.status = 500
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByTestId('latest-image-problem')).toHaveText('Latest image: no answer')
  await expect(picture(page)).toBeVisible()
})

test('nothing is shown without access or without a frame', async ({ page }) => {
  const mock = await mockSite(page)
  mock.status = 401
  await page.goto(`/site/${SITE}`)
  await expect.poll(() => mock.asked.length, { timeout: 15000 }).toBeGreaterThan(0)
  await expect(block(page)).toHaveCount(0)
  mock.status = 200
  mock.empty = true
  const asked = mock.asked.length
  await page.clock.runFor(61_000)
  await expect.poll(() => mock.asked.length).toBeGreaterThan(asked)
  await expect(block(page)).toHaveCount(0)
  expect(mock.previews).toHaveLength(0)
})

// The archive is shared: without a site its newest frame could be from another telescope.
for (const [name, archive] of [['no archive', null], ['an archive that names no site', {}]] as const) {
  test(`${name}: no image and no request`, async ({ page }) => {
    const mock = await mockSite(page, archive)
    await page.goto(`/site/${SITE}`)
    await expect(page.getByTestId('overview-modules')).toBeVisible({ timeout: 15000 })
    await page.clock.runFor(61_000)
    expect(mock.asked).toHaveLength(0)
    await expect(block(page)).toHaveCount(0)
  })
}

test('a public image module is enough, and gets no token', async ({ page }) => {
  const archive = await mockSite(page)
  const mock = await mockModule(page, {}, false)
  await page.goto(`/site/${SITE}`)
  await expect(picture(page)).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('latest-image-title')).toHaveText('Module aaa')
  await expect(block(page)).toContainText('R · 30 s')
  await expect(page.getByTestId('latest-image-age')).toHaveText('1 min ago')
  await expect(picture(page)).toHaveAttribute('src', `${MODULE}aaa.jpg`)
  expect(await picture(page).evaluate((img) => (img as unknown as { naturalWidth: number }).naturalWidth)).toBe(800)
  mock.id = 'bbb'
  await page.clock.runFor(61_000)
  await expect(picture(page)).toHaveAttribute('src', `${MODULE}bbb.jpg`)
  expect(mock.asked.filter((a) => a.auth !== undefined)).toEqual([])
  expect(archive.asked).toHaveLength(0)
})

test('an image module with a login gets the token, and the archive is not asked', async ({ page }) => {
  const archive = await mockSite(page)
  const mock = await mockModule(page, { login: true })
  await page.goto(`/site/${SITE}`)
  await expect(page.getByTestId('latest-image-title')).toHaveText('Module aaa', { timeout: 15000 })
  await expect(picture(page)).toHaveAttribute('src', /^data:image/)
  expect(mock.asked.map((a) => a.file)).toEqual(expect.arrayContaining(['latest.json', 'aaa.jpg']))
  for (const { auth } of mock.asked) expect(auth).toMatch(/^Bearer /)
  expect(archive.asked).toHaveLength(0)
})

test('the archive takes over from the module, but never with an older image', async ({ page }) => {
  const archive = await mockSite(page)
  const mock = await mockModule(page)
  mock.status = 502
  await page.goto(`/site/${SITE}`)
  await expect(page.getByTestId('latest-image-title')).toHaveText('M1', { timeout: 15000 })
  await expect(page.getByTestId('latest-image-problem')).toHaveCount(0)
  // the module is back, with a newer image
  mock.status = 200
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByTestId('latest-image-title')).toHaveText('Module aaa')
  // and gone again
  mock.status = 502
  const asked = archive.asked.length
  await page.clock.runFor(61_000)
  await expect.poll(() => archive.asked.length).toBeGreaterThan(asked)
  await expect(page.getByTestId('latest-image-title')).toHaveText('Module aaa')
  await expect(page.getByTestId('latest-image-problem')).toHaveCount(0)
})

test('neither the module nor the archive has an image', async ({ page }) => {
  const archive = await mockSite(page)
  archive.empty = true
  const mock = await mockModule(page)
  mock.status = 404
  await page.goto(`/site/${SITE}`)
  await expect.poll(() => archive.asked.length, { timeout: 15000 }).toBeGreaterThan(0)
  expect(mock.asked[0]!.file).toBe('latest.json')
  await expect(block(page)).toHaveCount(0)
})

for (const [name, withModule] of [['module', true], ['archive', false]] as const) {
  test(`a calibration frame says what it is (${name})`, async ({ page }) => {
    const archive = await mockSite(page)
    archive.type = 'dark'
    if (withModule) (await mockModule(page)).type = 'dark'
    await page.goto(`/site/${SITE}`)
    await expect(page.getByTestId('latest-image-title')).toHaveText('Dark', { timeout: 15000 })
    await expect(block(page)).toContainText(withModule ? 'R · 30 s' : 'V · 60 s')
    if (!withModule) expect(archive.asked.at(-1)!.searchParams.has('IMAGETYPE')).toBe(false)
  })
}

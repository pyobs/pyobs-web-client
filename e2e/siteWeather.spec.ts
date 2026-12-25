import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { CORS, KEYCLOAK, mockKeycloak } from './keycloakMock'

// The weather page of a site with mocked answers of pyobs-weather. Needs no XMPP server.

const SITE = 'monet.saao.ac.za'
const API = `https://weather.${SITE}/api/`
const NOW = Date.parse('2026-12-25T01:22:00Z')
const HOUR = 3_600_000
const iso = (ms: number) => new Date(ms).toISOString()

const WIND = [{ type: 'danger', min: 45 }, { type: 'warning', min: 35, max: 45 }]
type Row = [station: string, code: string, value: number | null, good: boolean | null, limits: object[]]
const TYPES = { temp: ['Temperature', '°C'], windspeed: ['Wind speed', 'km/h'], winddir: ['Wind dir', '°E of N'], rain: ['Raining', ''], sunalt: ['Solar altitude', '°'] } as Record<string, [string, string]>
const type = (code: string) => ({ code, name: TYPES[code]![0], unit: TYPES[code]![1] })
const ROWS: Row[] = [
  ['Thies', 'temp', 3.2, null, []],
  ['Tower', 'temp', 2.8, null, []],
  ['Thies', 'windspeed', 32, true, WIND],
  ['Thies', 'winddir', 300, null, []],
  ['Thies', 'rain', 0, true, [{ type: 'danger', min: 0.5, max: 1 }]],
  ['Observer', 'sunalt', -30, true, [{ type: 'danger', max: 0 }]],
]

type Mock = { rows: Row[]; asked: string[]; auth: (string | undefined)[]; down: Set<string>; good: boolean }

async function mockSite(page: Page, { weather = true, signedIn = false, real = '' } = {}): Promise<Mock> {
  const mock: Mock = { rows: ROWS, asked: [], auth: [], down: new Set(), good: true }
  // SHOTS: a folder with recorded answers of a real site, for screenshots.
  const recorded = real ? JSON.parse(readFileSync(`${process.env.SHOTS}/${real}.json`, 'utf8')) : null
  await page.clock.install({ time: recorded?.at ?? NOW })
  await page.addInitScript(([domain, used]) => {
    if (used) localStorage.setItem('pyobs_keycloak_used', '1')
    localStorage.setItem('pyobs_app_features', '1')
    if (!localStorage.getItem('pyobs_profiles')) {
      localStorage.setItem('pyobs_profiles', JSON.stringify([{ id: 'p', label: 'MONET', domain, xmpp: { jid: `tim@${domain}` }, services: {} }]))
    }
  }, [SITE, signedIn ? '1' : ''])
  await mockKeycloak(page)
  const services = [
    { type: 'admin', url: `https://admin.${SITE}/`, api: `https://admin.${SITE}/api/` },
    ...(weather ? [{ type: 'weather', url: `https://weather.${SITE}/`, api: API }] : []),
  ]
  await page.route(`https://${SITE}/.well-known/pyobs.json`, (route) => route.fulfill({ headers: CORS, json: { version: 1, name: 'MONET South', keycloak: KEYCLOAK, services } }))
  await page.route(`https://admin.${SITE}/api/**`, (route) => route.fulfill({ status: route.request().method() === 'OPTIONS' ? 204 : 404, headers: CORS, json: {} }))
  await page.route(`${API}**`, async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace('/api/', '')
    const at = await page.evaluate(() => Date.now()).catch(() => NOW)
    mock.asked.push(path + url.search)
    mock.auth.push(route.request().headers()['authorization'])
    if (mock.down.has(path)) return route.fulfill({ status: 500, headers: CORS, json: {} })
    if (recorded) return route.fulfill({ headers: CORS, json: recorded[path] })
    const send = (json: unknown) => route.fulfill({ headers: CORS, json })
    if (path === 'config/') return send({ value_types: Object.keys(TYPES).map(type), plot_types: ['temp', 'windspeed', 'winddir', 'rain'].map(type) })
    if (path === 'sensors/') return send(mock.rows.map(([station, code, value, good, limits]) => ({ station_code: station, station_name: station, type_code: code, type_name: TYPES[code]![0], unit: TYPES[code]![1], value, good, limits })))
    if (path === 'current/') {
      const sensors = Object.fromEntries(mock.rows.map(([, code, value, good]) => [code, { good, value }]))
      return send({ time: iso(at), good: mock.good, stale: false, evaluated_at: iso(at), sensors })
    }
    if (path === 'history/goodweather/') {
      const time = Array.from({ length: 25 }, (_, i) => at - (24 - i) * HOUR)
      return send({ changes: [{ time: iso(at - 14 * HOUR), good: false }, { time: iso(at - 2 * HOUR), good: true }], sun: { time: time.map((t) => iso(t).slice(0, -1)), alt: time.map((_, i) => (i > 10 && i < 22 ? 20 : -20)) } })
    }
    const code = path.split('/')[1]!
    const start = Math.ceil(Date.parse(url.searchParams.get('start')!) / 300_000)
    const end = Math.floor(Date.parse(url.searchParams.get('end')!) / 300_000)
    const data = Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => ({ time: iso((start + i) * 300_000), value: code === 'rain' ? 0 : 20 + 10 * Math.sin((start + i) / 20) }))
    const stations = mock.rows.filter((r) => r[1] === code && r[2] !== null)
    return send({ stations: stations.map(([name]) => ({ code: name, name, color: 'rgba(0, 90, 255, 1)', data })), areas: [] })
  })
  return mock
}

const verdict = (page: Page) => page.getByTestId('weather-verdict')
const value = (page: Page, name: string) => page.getByTestId('weather-value').filter({ hasText: name })
const chart = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const history = (mock: Mock, code: string) => mock.asked.filter((a) => a.startsWith(`history/${code}/`))
const noOverflow = (page: Page) => page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')

test('the weather opens from the line on the site card and shows values with their limits', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  const mock = await mockSite(page, { signedIn: true })
  await page.goto('/hub')
  const line = page.getByTestId('hub-weather')
  await expect(line).toHaveText('Weather: good', { timeout: 15000 })
  expect((await line.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await line.click()
  await expect(page).toHaveURL(/site-weather/)
  await expect(verdict(page)).toContainText('Good')
  await expect(verdict(page)).toContainText('since 23:22 UT')
  // with a limit first
  await expect(page.getByTestId('weather-value').first()).toContainText('Wind speed')
  await expect(value(page, 'Wind speed')).toContainText('bad above 45, good below 35')
  await expect(value(page, 'Wind speed')).toContainText('32.0 km/h')
  await expect(value(page, 'Raining')).toContainText('no')
  await expect(value(page, 'Solar altitude')).not.toContainText('bad')
  await value(page, 'Temperature').getByRole('button').click()
  await expect(value(page, 'Temperature').getByTestId('weather-stations')).toContainText('Tower')
  expect(await noOverflow(page)).toBe(true)
  expect(mock.auth.every((a) => a === undefined)).toBe(true)
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(/hub/)
})

test('charts load when they come into view, then only what is new; the period is remembered', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  const mock = await mockSite(page)
  await page.goto(`/site-weather/${SITE}`)
  await expect(verdict(page)).toBeVisible()
  expect(history(mock, 'winddir')).toHaveLength(0)
  await chart(page, 'Wind speed').scrollIntoViewIfNeeded()
  await expect(chart(page, 'Wind speed').getByTestId('chart-limit')).toHaveCount(2)
  await expect(chart(page, 'Wind speed').locator('svg')).toBeVisible()
  expect(history(mock, 'windspeed')).toHaveLength(1)
  await page.clock.runFor(301_000)
  await expect.poll(() => history(mock, 'windspeed').length).toBe(2)
  const again = new URLSearchParams(history(mock, 'windspeed')[1]!.split('?')[1])
  expect(Date.parse(again.get('end')!) - Date.parse(again.get('start')!)).toBeLessThan(HOUR)
  // a shorter time is cut from what is there
  const asked = history(mock, 'windspeed').length
  await page.getByRole('button', { name: '3 h', exact: true }).click()
  await expect(chart(page, 'Wind speed').getByRole('img')).toHaveAttribute('aria-label', /last 3 hours/)
  expect(history(mock, 'windspeed')).toHaveLength(asked)
  await chart(page, 'Wind speed').locator('svg').click({ position: { x: 150, y: 80 } })
  await expect(page.getByTestId('weather-chart-windspeed-readout')).toContainText(/\d\d:\d\d UT.*km\/h/)
  await page.reload()
  await expect(page.getByRole('button', { name: '3 h', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(await noOverflow(page)).toBe(true)
  await chart(page, 'Wind dir').scrollIntoViewIfNeeded()
  await expect(chart(page, 'Wind dir').locator('path[stroke-linecap=round]')).toHaveCount(1)
})

test('no data is not bad weather, on the card and on the page', async ({ page }) => {
  const mock = await mockSite(page, { signedIn: true })
  mock.good = false
  mock.rows = ROWS.map((r) => (r[1] === 'sunalt' ? r : [r[0], r[1], null, r[3] === null ? null : false, r[4]]))
  await page.goto('/hub')
  await expect(page.getByTestId('hub-weather')).toHaveText('Weather: no data', { timeout: 15000 })
  await page.goto(`/site-weather/${SITE}`)
  await expect(verdict(page).locator('strong')).toHaveText('No data')
  await expect(verdict(page)).toContainText('No data, counts as bad: Wind speed, Raining (Thies)')
  await expect(chart(page, 'Wind speed').getByTestId('weather-chart-empty')).toHaveText('No data in the last 24 hours.')
})

test('one answer missing leaves the rest alone, and the last values stay', async ({ page }) => {
  const mock = await mockSite(page)
  mock.down.add('config/').add('history/windspeed/')
  await page.goto(`/site-weather/${SITE}`)
  await expect(value(page, 'Wind speed')).toContainText('32.0 km/h')
  await expect(chart(page, 'Wind speed')).toContainText('No answer.')
  await expect(chart(page, 'Raining').locator('svg')).toBeVisible()
  mock.down.add('current/')
  await page.clock.runFor(31_000)
  await expect(verdict(page)).toContainText('No answer')
  await expect(value(page, 'Wind speed')).toContainText('32.0 km/h')
  mock.down.clear()
  // the chart has failed twice, so it waits a minute
  await page.clock.runFor(61_000)
  await expect(verdict(page)).not.toContainText('No answer')
  await expect(chart(page, 'Wind speed').locator('svg')).toBeVisible()
})

test('desktop: charts beside the values; a site without a weather service', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockSite(page)
  await page.goto(`/site-weather/${SITE}`)
  await expect(chart(page, 'Wind speed').locator('svg')).toBeVisible()
  const values = (await verdict(page).boundingBox())!
  expect((await chart(page, 'Wind speed').boundingBox())!.x).toBeGreaterThan(values.x + values.width)
  await page.unroute(`https://${SITE}/.well-known/pyobs.json`)
  await page.route(`https://${SITE}/.well-known/pyobs.json`, (route) => route.fulfill({ headers: CORS, json: { version: 1, name: 'MONET South', services: [] } }))
  await page.reload()
  await expect(page.getByTestId('weather-none')).toHaveText('MONET South has no weather service.')
})

test.describe('touch', () => {
  test.use({ hasTouch: true })
  test('values stay after a tap on a chart, and go when the finger scrolls the page', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 })
    await mockSite(page)
    await page.goto(`/site-weather/${SITE}`)
    const svg = chart(page, 'Wind speed').locator('svg')
    const readout = page.getByTestId('weather-chart-windspeed-readout')
    await chart(page, 'Wind speed').scrollIntoViewIfNeeded()
    await svg.tap({ position: { x: 150, y: 80 } })
    await expect(readout).toContainText(/\d\d:\d\d UT.*km\/h/)
    // what the browser sends when it takes the touch for scrolling
    await svg.dispatchEvent('pointercancel', { pointerType: 'touch' })
    await expect(readout).toHaveText('Tap the chart to read values.')
  })
})

for (const real of process.env.SHOTS ? ['north', 'south', 'iag'] : []) {
  test(`screenshots ${real}`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 3600 })
    await mockSite(page, { real })
    await page.goto(`/site-weather/${SITE}`)
    await expect(verdict(page)).toBeVisible()
    await page.waitForTimeout(1500)
    await page.screenshot({ path: `${process.env.SHOTS}/${real}.png` })
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.waitForTimeout(700)
    await page.screenshot({ path: `${process.env.SHOTS}/${real}-wide.png` })
  })
}

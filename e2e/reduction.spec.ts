import { test, expect, type Page } from '@playwright/test'
import { CORS, KEYCLOAK, mockKeycloak } from './keycloakMock'

// The nights of a site's pyobs-pipeline, and the bar with more services than fit. All services are mocked, no XMPP server.

const SITE = 'monet.saao.ac.za'
const PIPELINE = 'https://pipeline.monet.uni-goettingen.de/api/'
const NOW = Date.parse('2026-12-26T12:00:00Z')

const night = (id: number, date: string, more: object = {}) => ({
  id, date, status: 'COMPLETED', started_at: `${date}T15:00:00+00:00`, finished_at: `${date}T16:15:00+00:00`, frames: { total: 826, done: 826, failed: 0 }, masters: 13, deviating: 0, rejected: 0, ...more,
})
const NIGHTS = [
  night(50, '2026-12-25', { status: 'RUNNING', finished_at: null, frames: { total: 1794, done: 412, failed: 0 } }),
  night(49, '2026-12-24', { status: 'COMPLETED_WITH_ERRORS', frames: { total: 1051, done: 1051, failed: 2 }, deviating: 1, rejected: 1 }),
  night(48, '2026-12-23', { frames: { total: 0, done: 0, failed: 0 } }),
  night(47, '2026-12-22', { status: 'FAILED', frames: { total: 0, done: 0, failed: 0 } }),
  ...Array.from({ length: 30 }, (_, i) => night(46 - i, new Date(Date.UTC(2026, 11, 21 - i)).toISOString().slice(0, 10))),
]
const master = (type: string, more: object = {}) => ({ image_type: type, instrument: 'gf01', binning: '1x1', filter: null, exptime: null, filename: `monetn1m2-gf01-20261224-${type}-1x1.fits`, check: null, deviates: null, ...more })
const DETAILS = {
  calibs: [master('bias'), master('dark', { exptime: 60 }), master('skyflat', { filter: 'V', check: 'level 4.2 % above the median of 9 nights', deviates: true })],
  rejected_frames: [{ filename: 'monetn1m2-gf01-20261224-0007-b00.fits', reason: 'level 1200 is far from the median 300', action: 'marked invalid' }],
  failed_frames: [{ filename: 'monetn1m2-gf01-20261224-0101-e00.fits', error: 'No WCS found' }, { filename: 'monetn1m2-gf01-20261224-0102-e00.fits', error: null }],
  attempts: [{ id: 40, status: 'CANCELLED', started_at: '2026-12-25T10:00:00+00:00', finished_at: null }],
}
const line = (s: number, level: string, text: string) => `2026-12-25 15:00:${String(s).padStart(2, '0')},100 ${level} pyobs.utils.pipeline: ${text}`

type Mock = { asked: { url: URL; auth: string | undefined }[]; status: number; enabled: boolean; nights: ReturnType<typeof night>[] }
async function mockSite(page: Page, options: { url?: string; pipeline?: boolean } = {}): Promise<Mock> {
  const mock: Mock = { asked: [], status: 200, enabled: true, nights: [...NIGHTS] }
  await page.clock.install({ time: NOW })
  await page.addInitScript((domain) => {
    localStorage.setItem('pyobs_keycloak_used', '1')
    localStorage.setItem('pyobs_app_features', '1')
    localStorage.setItem('pyobs_profiles', JSON.stringify([{ id: 'p', label: 'MONET', domain, xmpp: { jid: `tim@${domain}` }, services: {} }]))
  }, SITE)
  await mockKeycloak(page)
  const url = options.url ?? PIPELINE
  const services = [
    { type: 'portal', url: `https://observe.${SITE}/`, api: `https://observe.${SITE}/api/` },
    { type: 'archive', url: 'https://archive.monet.uni-goettingen.de/', site: 'monets' },
    ...(options.pipeline === false ? [] : [{ type: 'pipeline', url, api: url, site: 'monets' }]),
    { type: 'weather', url: `https://weather.${SITE}/`, api: `https://weather.${SITE}/api/` },
    { type: 'webcam', name: 'Inside', url: `https://${SITE}/webcams/inside` },
    { type: 'admin', url: `https://admin.${SITE}/`, api: `https://admin.${SITE}/api/` },
  ]
  // Whatever else the site has does not answer here.
  await page.route(new RegExp(`https://([a-z]+\\.)?${SITE.replace(/\./g, '\\.')}/`), (route) =>
    route.request().method() === 'OPTIONS' ? route.fulfill({ status: 204, headers: CORS }) : route.fulfill({ status: 500, headers: CORS, json: {} }),
  )
  await page.route(`https://${SITE}/.well-known/pyobs.json`, (route) => route.fulfill({ headers: CORS, json: { version: 1, name: 'MONET South', keycloak: KEYCLOAK, services } }))
  await page.route(/https:\/\/pipeline\./, (route) => {
    const asked = new URL(route.request().url())
    const send = (json: object, status = 200) => route.fulfill({ status, headers: CORS, json })
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    mock.asked.push({ url: asked, auth: route.request().headers()['authorization'] })
    if (mock.status !== 200) return send({ error: 'no' }, mock.status)
    const path = asked.pathname.replace('/api/', '')
    if (path === 'periods/') {
      const [offset, limit] = ['offset', 'limit'].map((k) => Number(asked.searchParams.get(k))) as [number, number]
      const site = { site: 'monets', name: 'monets', enabled: mock.enabled, next_run: mock.enabled ? '2026-12-27T06:34:08+00:00' : null }
      return send({ site, count: mock.nights.length, results: mock.nights.slice(offset, offset + limit) })
    }
    const id = Number(path.split('/')[1])
    if (path.endsWith('/log/')) {
      const warnings = [line(1, 'WARNING', 'Negative values in array'), line(2, 'WARNING', 'Negative values in array'), line(3, 'WARNING', 'Negative values in array'), line(4, 'ERROR', `No WCS found for ${'x'.repeat(80)}`)]
      const all = asked.searchParams.get('level') !== 'warning'
      return send({ status: 'COMPLETED', log: (all ? [line(0, 'INFO', 'Retrieving configurations'), ...warnings] : warnings).join('\n'), size: 9, truncated: all })
    }
    const found = id === 40 ? night(40, '2026-12-24', { status: 'CANCELLED' }) : mock.nights.find((n) => n.id === id)
    return found ? send({ ...found, site: 'monets', ...(id === 49 ? DETAILS : { calibs: [], rejected_frames: [], failed_frames: [], attempts: [] }) }) : send({ error: 'Unknown period' }, 404)
  })
  return mock
}
const noOverflow = (page: Page) => page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })))
const LIST = `/reduction/${SITE}`

test('from the overview to the nights, one night, and its log', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const mock = await mockSite(page)
  await page.goto(`/site/${SITE}`)
  const row = page.getByTestId('overview-reduction')
  await expect(row).toContainText('Reduction of 25 Dec: running, 412 of 1794 frames', { timeout: 15000 })
  expect(mock.asked[0]!.auth).toMatch(/^Bearer /)
  expect(mock.asked[0]!.url.searchParams.get('site')).toBe('monets')
  await shot(page, 'reduction-overview')
  await row.click()

  const nights = page.getByTestId('reduction-night')
  await expect(nights).toHaveCount(30)
  await expect(nights.nth(1)).toContainText('2 failed frames')
  await expect(nights.nth(1)).toContainText('1 master to check')
  await expect(nights.nth(2)).toContainText('no frames')
  await expect(page.getByTestId('reduction-next')).toHaveText('Next run: 2026-12-27 06:34 UTC')
  expect(await noOverflow(page)).toBe(true)
  await shot(page, 'reduction-list')
  await page.getByTestId('reduction-more').click()
  await expect(nights).toHaveCount(34)
  await expect(page.getByTestId('reduction-more')).toHaveCount(0)

  await nights.nth(1).click()
  await expect(page.getByRole('heading', { name: /Thu, 24 Dec 2026/ })).toBeVisible()
  await expect(page.getByTestId('night-state')).toContainText('1049 frames')
  await expect(page.getByTestId('night-state')).toContainText('took 1 h 15 min')
  await expect(page.getByTestId('night-failed')).toContainText('No WCS found')
  await expect(page.getByTestId('night-failed')).toContainText('No reason given.')
  await expect(page.getByTestId('night-rejected')).toContainText('marked invalid')
  // the deviating one first
  await expect(page.getByTestId('night-masters').locator('.border-top').first()).toContainText('skyflat')
  expect(mock.asked.some((a) => a.url.pathname.endsWith('/log/'))).toBe(false)
  expect(await noOverflow(page)).toBe(true)
  await shot(page, 'reduction-night')

  await page.getByRole('button', { name: 'Warnings' }).click()
  const log = page.getByTestId('night-log')
  await expect(log).toContainText('… the same 2 more times')
  await expect(log).not.toContainText('Retrieving')
  await page.getByRole('button', { name: 'All lines' }).click()
  await expect(log).toContainText('Retrieving configurations')
  await expect(log).toContainText('Only the end')
  expect(await noOverflow(page)).toBe(true)
  await log.scrollIntoViewIfNeeded()
  await shot(page, 'reduction-log')

  await page.getByTestId('night-attempts').getByRole('link').click()
  await expect(page.getByTestId('night-state')).toContainText('cancelled')
  await expect(log).toHaveCount(0)
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(nights.first()).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(/\/site\//)
})

test('a running night is read again by itself, a finished list is not', async ({ page }) => {
  const mock = await mockSite(page)
  await page.goto(LIST)
  const first = page.getByTestId('reduction-night').first()
  await expect(first).toContainText('412 of 1794 frames', { timeout: 15000 })
  mock.nights[0] = night(50, '2026-12-25', { frames: { total: 1794, done: 1794, failed: 0 } })
  await page.clock.runFor(31_000)
  await expect(first).toContainText('completed')
  const before = mock.asked.length
  await page.clock.runFor(120_000)
  expect(mock.asked).toHaveLength(before)
})

test('what is missing or goes wrong is said', async ({ page }) => {
  const mock = await mockSite(page)
  mock.enabled = false
  await page.goto(LIST)
  await expect(page.getByTestId('reduction-next')).toHaveText('The reduction is switched off at this site.', { timeout: 15000 })
  const refresh = page.getByRole('button', { name: 'Refresh' })
  for (const [status, text] of [
    [403, 'Your account has no access to the pipeline.'],
    [404, "The pipeline doesn't know this site."],
    [500, "The pipeline's answer could not be used."],
  ] as const) {
    mock.status = status
    await refresh.click()
    await expect(page.getByTestId('service-problem')).toHaveText(text)
  }
  // what was read before stays
  await expect(page.getByTestId('reduction-night')).toHaveCount(30)
  mock.status = 200
  await page.goto(`${LIST}/99`)
  await expect(page.getByTestId('service-problem')).toHaveText("The pipeline doesn't have this run.")
  mock.status = 403
  await page.goto(`/site/${SITE}`)
  // Not for this account: the overview says nothing about it, and the bar leaves it out.
  await expect(page.getByTestId('overview-reduction')).toHaveCount(0)
  await expect(page.getByTestId('site-nav-reduction')).toHaveCount(0)
  await expect(page.getByTestId('site-nav-schedule')).toBeAttached()
  // Access given later: the next look at the overview finds out.
  mock.status = 200
  await page.reload()
  await expect(page.getByTestId('site-nav-reduction')).toBeAttached()
})

test('without a pipeline, or with one on a domain the login server does not list, nothing is asked', async ({ page }) => {
  const mock = await mockSite(page, { url: 'https://pipeline.evil.example/api/' })
  await page.goto(LIST)
  await expect(page.getByTestId('reduction-missing')).toHaveText('MONET South has no pipeline for this app.', { timeout: 15000 })
  await page.goto(`/site/${SITE}`)
  await expect(page.getByTestId('site-nav-xmpp')).toBeAttached()
  await expect(page.getByTestId('overview-reduction')).toHaveCount(0)
  await expect(page.getByTestId('site-nav-reduction')).toHaveCount(0)
  expect(mock.asked).toHaveLength(0)
})

test('the bar scrolls when the services do not fit, with the open one in view', async ({ page }) => {
  await mockSite(page)
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto(`/site/${SITE}`)
  const bar = page.getByTestId('site-nav-entries')
  await expect(bar.getByRole('button')).toHaveText(['Overview', 'Logs', 'Modules', 'Events', 'Shell', 'Schedule', 'Tasks', 'Archive', 'Reduction', 'Weather', 'Webcams'], { timeout: 15000 })
  const left = () => bar.evaluate((e) => e.scrollLeft)
  const room = () => bar.evaluate((e) => e.scrollWidth - e.clientWidth)
  expect(await left()).toBe(0)
  expect(await room()).toBe(256)
  // Tasks is cut off, so that one sees there is more
  await expect(page.getByTestId('site-nav-tasks')).toBeInViewport({ ratio: 0.3 })
  await expect(page.getByTestId('site-nav-tasks')).not.toBeInViewport({ ratio: 0.7 })
  await expect(page.getByTestId('site-nav-webcams')).not.toBeInViewport()
  expect(await noOverflow(page)).toBe(true)
  await bar.hover()
  await page.mouse.wheel(0, 300)
  await expect.poll(left).toBe(256)
  await page.mouse.wheel(0, -300)
  await expect.poll(left).toBe(0)

  await page.goto(`/webcams/${SITE}`)
  await expect(page.getByTestId('site-nav-webcams')).toBeInViewport({ ratio: 1, timeout: 15000 })
  await shot(page, 'bar-end')
  for (const width of [616, 1280]) {
    await page.setViewportSize({ width, height: 740 })
    expect(await room(), String(width)).toBe(0)
  }
  await shot(page, 'bar-wide')
})

test('a night next to the others, its other attempts keep it marked, and older ones stay in the list', async ({ page }) => {
  await mockSite(page)
  await page.setViewportSize({ width: 992, height: 700 })
  await page.goto(`/site/${SITE}`)
  await page.getByTestId('site-nav-reduction').click({ timeout: 15000 })
  await expect(page.getByTestId('split-hint')).toHaveText('Choose a night')
  const nights = page.getByTestId('reduction-night')
  const marked = page.locator('[data-entry][aria-current]')
  await page.getByTestId('reduction-more').click()
  await expect(nights).toHaveCount(34)
  await nights.nth(1).click()
  await expect(page.getByTestId('night-failed')).toBeVisible()
  await expect(marked).toHaveCount(1)
  await expect(marked).toContainText('24 Dec')
  for (const part of ['split-list', 'split-detail']) {
    expect(await page.getByTestId(part).locator('.screen').evaluate((e) => e.scrollWidth <= e.clientWidth), part).toBe(true)
  }
  await shot(page, 'reduction-split')
  await page.getByTestId('night-attempts').getByRole('link').click()
  await expect(page.getByTestId('night-state')).toContainText('cancelled')
  await expect(marked).toHaveCount(1)
  await expect(marked).toContainText('24 Dec')
  await nights.nth(33).click()
  await expect(marked).toBeInViewport({ ratio: 1 })
  await expect(nights).toHaveCount(34)
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(/\/site\//)
})

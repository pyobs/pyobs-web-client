import { test, expect, type Page } from '@playwright/test'
import { CORS, KEYCLOAK, mockKeycloak } from './keycloakMock'

// The last observations of a site and their frames, with a mocked portal and archive. Needs no XMPP server.

const SITE = 'monet.saao.ac.za'
const PORTAL = `https://observe.${SITE}/api/`
const ARCHIVE = 'https://archive.monet.uni-goettingen.de/'
// In the middle of a night there.
const NOW = Date.parse('2026-11-10T22:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()
const MIN = 60_000

const obs = (id: number, minutesAgo: number, more: object = {}) => ({
  id, task: 'm51', state: 'completed', start: iso(NOW - minutesAgo * MIN), end: iso(NOW - (minutesAgo - 20) * MIN), target: { name: 'M51' }, obsnum: `20261224-${String(id).padStart(3, '0')}`, priority: 1,
  archive_url: `${ARCHIVE}?OBSNUM=${id}`, ...more,
})
const frame = (id: number, level: number) => ({
  id, basename: `monets_${level}_${id}`, SITEID: 'monets', INSTRUME: 'fl02', RLEVEL: level, DATE_OBS: iso(NOW - 60 * MIN + id * 1000).slice(0, -1), FILTER: 'V', OBJECT: 'M51', EXPTIME: 60, OBSTYPE: 'object', binning: '1x1',
})

type Asked = { url: URL; auth: string | undefined }
type Mock = { archive: Asked[]; status: number; raw: number; reduced: number; observations: ReturnType<typeof obs>[] }

async function mockSite(page: Page, archiveUrl: string | null = ARCHIVE): Promise<Mock> {
  const mock: Mock = { archive: [], status: 200, raw: 130, reduced: 2, observations: Array.from({ length: 12 }, (_, i) => obs(i + 1, 60 * (13 - i))) }
  await page.clock.install({ time: NOW })
  await page.addInitScript((domain) => {
    localStorage.setItem('pyobs_keycloak_used', '1')
    localStorage.setItem('pyobs_app_features', '1')
    localStorage.setItem('pyobs_profiles', JSON.stringify([{ id: 'p', label: 'MONET', domain, xmpp: { jid: `tim@${domain}` }, services: {} }]))
  }, SITE)
  await mockKeycloak(page)
  const services = [
    { type: 'portal', url: `https://observe.${SITE}/`, api: PORTAL },
    ...(archiveUrl ? [{ type: 'archive', url: archiveUrl, api: archiveUrl, site: 'monets' }] : []),
  ]
  await page.route(`https://${SITE}/.well-known/pyobs.json`, (route) => route.fulfill({ headers: CORS, json: { version: 1, name: 'MONET South', keycloak: KEYCLOAK, services } }))
  await page.route(`${PORTAL}**`, (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace('/api/', '')
    const send = (json: unknown, status = 200) => route.fulfill({ status, headers: CORS, json: json as object })
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (path === 'observations/') return send({ count: mock.observations.length, next: null, previous: null, results: mock.observations })
    if (path.startsWith('observations/')) {
      const found = mock.observations.find((o) => path === `observations/${o.id}/`)
      return found ? send(found) : send({ detail: 'Not found.' }, 404)
    }
    if (path === 'tasks/') return send({ count: 1, next: null, results: [{ id: 'm51', name: 'M51 monitoring', project: 'pub' }] })
    if (path === 'tasks/m51/') return send({ id: 'm51', name: 'M51 monitoring', project: 'pub', duration: 1200, priority: 1, active: true, script: null, constraints: [], merits: [], target: null })
    if (path === 'site/') return send({ latitude: -32.4, longitude: 20.8 })
    if (path === 'me/') return send({ username: 'tim', is_superuser: true })
    return send({ count: 0, next: null, results: [] })
  })
  await page.route(/https:\/\/(archive\.monet\.uni-goettingen\.de|archive\.evil\.example)\//, (route) => {
    const url = new URL(route.request().url())
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    mock.archive.push({ url, auth: route.request().headers()['authorization'] })
    if (mock.status !== 200) return route.fulfill({ status: mock.status, headers: CORS, json: { detail: 'no' } })
    if (url.pathname.endsWith('/headers/')) return route.fulfill({ headers: CORS, json: { results: [{ key: 'AIRMASS', value: 1.23 }, { key: 'AUTOGUIDER VERSION PYOBS-CORE', value: '2.51.2' }, { key: 'OBSERVER', value: 'x'.repeat(90) }] } })
    const level = Number(url.searchParams.get('RLEVEL'))
    const count = level ? mock.reduced : mock.raw
    const offset = Number(url.searchParams.get('offset'))
    const results = Array.from({ length: Math.min(100, count - offset) }, (_, i) => frame(level * 1000 + offset + i + 1, level))
    return route.fulfill({ headers: CORS, json: { count, results } })
  })
  return mock
}
const noOverflow = (page: Page) => page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })))
const FRAMES = `/portal/${SITE}/observations/12/frames`

test('from the bar to the last observations, the frames and their headers', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const mock = await mockSite(page)
  await page.goto(`/portal/${SITE}/schedule`)
  await page.getByTestId('site-nav-archive').click({ timeout: 15000 })
  const rows = page.getByTestId('last-observation')
  await expect(rows).toHaveCount(10)
  await expect(rows.first()).toContainText('M51 monitoring')
  await expect(rows.first()).toHaveAttribute('href', /observations\/12\/frames/)
  expect(await noOverflow(page)).toBe(true)
  await shot(page, 'last')
  await rows.first().click()

  await expect(page.getByRole('heading', { name: 'Frames · M51 monitoring' })).toBeVisible()
  // reduced first
  await expect(page.getByRole('button', { name: 'Reduced (2)' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('frame')).toHaveCount(2)
  const asked = mock.archive[0]!
  expect(asked.auth).toMatch(/^Bearer /)
  expect(asked.url.searchParams.get('SITE')).toBe('monets')
  expect(asked.url.searchParams.get('OBSNUM')).toBe('20261224-012')
  await page.getByTestId('frame').first().getByRole('button').first().click()
  await expect(page.getByTestId('frame-details')).toContainText('monets_1_1001')
  expect(mock.archive.some((a) => a.url.pathname.includes('headers'))).toBe(false)
  await page.getByRole('button', { name: 'FITS headers' }).click()
  await expect(page.getByTestId('frame-headers')).toContainText('AIRMASS')
  expect(await noOverflow(page)).toBe(true)
  await shot(page, 'frames')
  await page.getByRole('searchbox').fill('airm')
  await expect(page.getByTestId('frame-headers')).not.toContainText('OBSERVER')

  await page.getByRole('button', { name: 'Raw (130)' }).click()
  await expect(page.getByTestId('frame')).toHaveCount(100)
  await page.getByTestId('frames-more').click()
  await expect(page.getByTestId('frame')).toHaveCount(130)
  await expect(page.getByTestId('frames-more')).toHaveCount(0)

  await page.getByRole('button', { name: 'Back' }).click()
  await expect(rows).toHaveCount(10)
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(/\/site\//)
})

test('from an observation in the schedule', async ({ page }) => {
  const mock = await mockSite(page)
  mock.observations = [obs(1, 10, { state: 'completed', end: iso(NOW - 5 * MIN) })]
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(`/portal/${SITE}/schedule`)
  await page.getByRole('button', { name: /M51 monitoring/ }).first().click({ timeout: 15000 })
  await page.getByTestId('schedule-frames').click()
  await expect(page).toHaveURL(/observations\/1\/frames/)
  await expect(page.getByTestId('frame')).toHaveCount(2)
})

test('why an observation has failed', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const mock = await mockSite(page)
  mock.observations = [obs(12, 60, { state: 'failed', failure_reason: 'Telescope or another device was set to local mode' })]
  await page.goto(FRAMES)
  await expect(page.getByTestId('failure-reason')).toHaveText('Reason: Telescope or another device was set to local mode', { timeout: 15000 })
  expect(await noOverflow(page)).toBe(true)
  await shot(page, 'reason')
  mock.observations = [obs(12, 60)]
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByTestId('failure-reason')).toHaveCount(0)
})

test('only raw frames, none, and what goes wrong is said', async ({ page }) => {
  await page.setViewportSize({ width: 823, height: 1316 })
  const mock = await mockSite(page)
  mock.reduced = 0
  mock.raw = 3
  await page.goto(FRAMES)
  await expect(page.getByRole('button', { name: 'Raw (3)' })).toHaveAttribute('aria-pressed', 'true', { timeout: 15000 })
  await page.getByRole('button', { name: 'Reduced (0)' }).click()
  await expect(page.getByText('Not reduced yet.')).toBeVisible()
  const refresh = page.getByRole('button', { name: 'Refresh' })
  mock.status = 401
  await refresh.click()
  await expect(page.getByTestId('service-problem')).toHaveText('Your account has no access to the archive.')
  mock.status = 500
  await refresh.click()
  await expect(page.getByTestId('service-problem')).toHaveText("The archive's answer could not be used.")
  mock.status = 200
  mock.raw = 0
  await refresh.click()
  await expect(page.getByTestId('frames-empty')).toBeVisible()
  await expect(page.getByTestId('service-problem')).toHaveCount(0)
  await page.goto(`/portal/${SITE}/observations/99/frames`)
  await expect(page.getByTestId('service-problem')).toContainText("The portal doesn't have this observation")
})

test('without an archive the last observations lead to the task', async ({ page }) => {
  const mock = await mockSite(page, null)
  await page.goto(`/portal/${SITE}/observations`)
  await expect(page.getByTestId('last-observation').first()).toHaveAttribute('href', /tasks\/m51/, { timeout: 15000 })
  await page.goto(FRAMES)
  await expect(page.getByTestId('frames-missing')).toHaveText('MONET South has no archive for this app.')
  // A notification leads here too, so the observation is shown anyway.
  await expect(page.getByTestId('frames-observation')).toContainText(/Completed.*M51/is)
  mock.observations = []
  await page.goto(`/portal/${SITE}/observations`)
  await expect(page.getByTestId('last-empty')).toHaveText('Nothing was observed in the last 60 days.')
})

test('an archive on a domain the login server does not list gets no request', async ({ page }) => {
  const mock = await mockSite(page, 'https://archive.evil.example/')
  await page.goto(FRAMES)
  await expect(page.getByTestId('frames-missing')).toBeVisible({ timeout: 15000 })
  expect(mock.archive).toHaveLength(0)
})

test('the frames next to the last observations, also of one opened from a task', async ({ page }) => {
  const mock = await mockSite(page)
  await page.setViewportSize({ width: 992, height: 700 })
  await page.goto(`/site/${SITE}`)
  await page.getByTestId('site-nav-archive').click({ timeout: 15000 })
  await expect(page.getByTestId('split-hint')).toHaveText('Choose an observation')
  const rows = page.getByTestId('last-observation')
  const marked = page.locator('[data-entry][aria-current]')
  await rows.nth(0).click()
  await expect(page.getByTestId('frames-observation')).toContainText('20261224-012')
  await expect(page.getByTestId('frame')).toHaveCount(2)
  mock.reduced = 0
  mock.raw = 3
  await rows.nth(1).click()
  await expect(page.getByTestId('frames-observation')).toContainText('20261224-011')
  await expect(page.getByTestId('frame')).toHaveCount(3)
  await expect(marked).toHaveCount(1)
  await expect(marked).toHaveAttribute('href', /observations\/11\/frames/)
  for (const part of ['split-list', 'split-detail']) {
    expect(await page.getByTestId(part).locator('.screen').evaluate((e) => e.scrollWidth <= e.clientWidth), part).toBe(true)
  }
  await shot(page, 'archive-split')
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(/\/site\//)

  // From a task: back to it, also after looking at another observation.
  await page.getByTestId('site-nav-tasks').click()
  const push = (path: string) => page.evaluate(`void document.querySelector('#app').__vue_app__.config.globalProperties.$router.push('/portal/${SITE}/${path}')`)
  await push('tasks/m51')
  await expect(page.locator('#t-name')).toHaveValue('M51 monitoring')
  await push('observations/12/frames')
  await rows.nth(1).click()
  await expect(marked).toHaveAttribute('href', /observations\/11\/frames/)
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(/tasks\/m51$/)
})

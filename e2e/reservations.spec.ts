import { test, expect, type Page, type Route } from '@playwright/test'
import { CORS, KEYCLOAK, mockKeycloak } from './keycloakMock'
import { mockXmpp } from './xmppMock'

// The reservations of a telescope against a mocked portal that keeps what it is told.
test.use({ timezoneId: 'Europe/Berlin', viewport: { width: 390, height: 844 } })

const SITE = 'iag50srv.astro.physik.uni-goettingen.de'
const JID = `tim@${SITE}`
const PAGE = `/reservations/${SITE}`
const NOW = Date.parse('2027-01-14T16:00:00Z')
type Row = { id: number; start: string; end: string; reason: string; created_by: string | null; cameras_unplugged: boolean }

async function start(page: Page, options: { manage?: boolean; off?: boolean; path?: string; login?: boolean; modules?: Record<string, string[]> } = {}) {
  const state = {
    rows: [
      { id: 1, start: '2027-01-10T18:00:00Z', end: '2027-01-10T20:00:00Z', reason: 'Old one', created_by: 'tim', cameras_unplugged: true },
      { id: 2, start: '2027-01-14T18:00:00Z', end: '2027-01-14T21:00:00Z', reason: 'Public night', created_by: 'tim', cameras_unplugged: true },
      { id: 3, start: '2027-01-20T18:00:00Z', end: '2027-01-20T21:00:00Z', reason: 'Students', created_by: null, cameras_unplugged: false },
    ] as Row[],
    writes: [] as { method: string; body: unknown }[],
    lost: false,
  }
  await page.clock.install({ time: NOW })
  await mockKeycloak(page)
  await page.route(`https://${SITE}/.well-known/pyobs.json`, (route) =>
    route.fulfill({
      headers: CORS,
      json: {
        version: 1, name: 'IAG 50cm', keycloak: KEYCLOAK, location: { latitude: 51.56, longitude: 9.94, timezone: 'Europe/Berlin' },
        xmpp: { domain: SITE, websocket: `wss://${SITE}/ws` },
        services: [
          { type: 'portal', url: `https://observe.${SITE}/`, api: `https://observe.${SITE}/api/`, ...(options.off ? {} : { reservations: true }) },
          { type: 'admin', url: `https://admin.${SITE}/`, api: `https://admin.${SITE}/api/` },
          { type: 'weather', url: `https://weather.${SITE}/` },
          { type: 'archive', url: 'https://archive.monet.uni-goettingen.de/', api: 'https://archive.monet.uni-goettingen.de/', site: 'x' },
          { type: 'pipeline', url: 'https://pipeline.monet.uni-goettingen.de/', api: 'https://pipeline.monet.uni-goettingen.de/api/', site: 'x' },
        ],
      },
    }),
  )
  await page.route(`https://admin.${SITE}/**`, (route) => route.fulfill({ status: 404, headers: CORS, json: {} }))
  const full = (r: Row) => ({
    ...r, blocked_start: new Date(Date.parse(r.start) - (r.cameras_unplugged ? 45 : 0) * 60_000).toISOString(), blocked_end: r.end,
  })
  await page.route(`https://observe.${SITE}/api/**`, (route: Route) => {
    const request = route.request()
    const url = new URL(request.url())
    const json = (body: unknown, status = 200) => route.fulfill({ status, headers: CORS, json: body })
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (url.pathname.endsWith('/me/')) return json({ username: 'tim', is_superuser: options.manage !== false, can_manage_reservations: options.manage !== false })
    if (url.pathname.endsWith('/site/')) return json({ latitude: 51.56, longitude: 9.94 })
    const id = Number(/\/reservations\/(\d+)\/$/.exec(url.pathname)?.[1] ?? 0)
    if (!url.pathname.includes('/reservations/')) return json({ count: 0, next: null, results: [] })
    if (request.method() === 'GET') return json({ count: state.rows.length, next: null, results: state.rows.map(full) })
    const body = request.method() === 'DELETE' ? null : (request.postDataJSON() as Partial<Row>)
    state.writes.push({ method: request.method(), body })
    if (request.method() === 'DELETE') {
      state.rows = state.rows.filter((r) => r.id !== id)
      return route.fulfill({ status: 204, headers: CORS })
    }
    if (body!.reason === 'Overlap') return json({ non_field_errors: ['Overlaps with another reservation (UTC): Public night.'] }, 400)
    if (body!.reason === 'Past') return json({ start: ['Must not be in the past.'] }, 400)
    const row = { ...(state.rows.find((r) => r.id === id) ?? { id: 9, created_by: 'tim' }), ...body } as Row
    state.rows = [...state.rows.filter((r) => r.id !== row.id), row].sort((a, b) => a.start.localeCompare(b.start))
    if (state.lost) return route.abort('connectionreset')
    return json(full(row), id ? 200 : 201)
  })
  await mockXmpp(page, SITE, options.modules ?? { handover: ['IHandover'], telescope: ['ITelescope'] })
  await page.addInitScript(([site, jid, login]) => {
    localStorage.setItem('pyobs_keycloak_used', '1')
    localStorage.setItem('pyobs_app_features', '1')
    localStorage.setItem('pyobs_site_list', JSON.stringify([{ domain: site }]))
    if (!login) return
    localStorage.setItem('pyobs_xmpp_logins', JSON.stringify([{ jid }]))
    localStorage.setItem(`capacitor-storage_pw:${jid}`, JSON.stringify('right'))
  }, [SITE, JID, options.login ?? false] as const)
  await page.goto(options.path ?? PAGE)
  return state
}
const card = (page: Page, id: number) => page.getByTestId(`reservation-${id}`)

test('shows what is coming, with UTC, and past ones on request', async ({ page }) => {
  await start(page)
  await expect(card(page, 2)).toContainText('Next')
  await expect(card(page, 2)).toContainText('Thu 14 Jan 2027, 19:00 to 22:00')
  await expect(card(page, 2)).toContainText('(18:00 to 21:00 UTC)')
  await expect(card(page, 2)).toContainText('blocked from 18:15')
  await expect(card(page, 2)).toContainText('Reserved by tim')
  await expect(card(page, 3)).toContainText('Cameras stay connected')
  await expect(card(page, 3)).not.toContainText('Reserved by')
  await expect(page.getByTestId('reservation-site-time')).toHaveCount(0)
  await expect(card(page, 1)).toHaveCount(0)
  await page.getByRole('button', { name: 'Show past' }).click()
  await expect(card(page, 1)).toBeVisible()
  await expect(card(page, 1).getByRole('button')).toHaveCount(0)
  // the active entry of the bar is in view, although there are more than fit
  await expect(page.getByTestId('site-nav-reservations')).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId('site-nav-reservations')).toHaveClass(/active/)
})

test('creates one: UTC below the fields, a proposed end, answers of the portal at their place', async ({ page }) => {
  const state = await start(page)
  await page.getByRole('button', { name: 'New reservation' }).click()
  await expect(page.getByTestId('site-nav')).toHaveCount(0)
  await page.getByRole('button', { name: 'Reserve' }).click()
  await expect(page.getByText('Needs a date and a time.')).toHaveCount(2)
  expect(state.writes).toHaveLength(0)

  await page.getByLabel('Start').fill('2027-07-01T22:00')
  await expect(page.getByLabel('End')).toHaveValue('2027-07-02T01:00')
  await expect(page.getByTestId('reservation-start-utc')).toHaveText('Thu 1 Jul 2027, 20:00 UTC')
  await page.getByLabel('Reason').fill('Overlap')
  await page.getByRole('button', { name: 'Reserve' }).click()
  await expect(page.getByTestId('reservation-error')).toContainText('Overlaps with another reservation')
  await page.getByLabel('Reason').fill('Past')
  await page.getByRole('button', { name: 'Reserve' }).click()
  await expect(page.getByText('Must not be in the past.')).toBeVisible()
  await expect(page.getByTestId('reservation-error')).toHaveCount(0)

  await page.getByLabel('Reason').fill('Summer night')
  await page.getByRole('button', { name: 'Reserve' }).click()
  await expect(card(page, 9)).toContainText('Summer night')
  await expect(page).toHaveURL(new RegExp(`${PAGE}$`))
  expect(state.writes.at(-1)).toEqual({
    method: 'POST',
    body: { start: '2027-07-01T20:00:00.000Z', end: '2027-07-01T23:00:00.000Z', reason: 'Summer night', cameras_unplugged: true },
  })
})

test('changes only what was changed, and back closes the form', async ({ page }) => {
  const state = await start(page)
  await card(page, 3).getByRole('button', { name: 'Change' }).click()
  await expect(page.getByLabel('Reason')).toHaveValue('Students')
  await page.goBack()
  await expect(page.getByTestId('reservation-form')).toHaveCount(0)
  await card(page, 3).getByRole('button', { name: 'Change' }).click()
  await page.getByLabel('End').fill('2027-01-20T23:00')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(card(page, 3)).toContainText('19:00 to 23:00')
  expect(state.writes).toEqual([{ method: 'PATCH', body: { end: '2027-01-20T22:00:00.000Z' } }])
})

test('deletes with a second tap', async ({ page }) => {
  const state = await start(page)
  await card(page, 3).getByRole('button', { name: 'Change' }).click()
  await page.getByRole('button', { name: 'Delete' }).click()
  expect(state.writes).toHaveLength(0)
  await page.getByRole('button', { name: 'Delete?' }).click()
  await expect(card(page, 2)).toBeVisible()
  await expect(card(page, 3)).toHaveCount(0)
  expect(state.writes).toEqual([{ method: 'DELETE', body: null }])
})

test('a lost answer: says so, sends nothing again, and the list has it', async ({ page }) => {
  const state = await start(page)
  state.lost = true
  await card(page, 3).getByRole('button', { name: 'Change' }).click()
  await page.getByLabel('Reason').fill('Lost')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByTestId('reservation-error')).toContainText('may have been done')
  expect(state.writes).toHaveLength(1)
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(card(page, 3)).toContainText('Lost')
})

test('without the right: the same list, no buttons, and no form by its address', async ({ page }) => {
  await start(page, { manage: false, path: `${PAGE}?edit=2` })
  await expect(card(page, 2)).toBeVisible()
  await expect(page.getByTestId('reservation-form')).toHaveCount(0)
  await page.goto(PAGE)
  await expect(card(page, 2)).toBeVisible()
  await expect(page.getByRole('button', { name: 'New reservation' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Change' })).toHaveCount(0)
})

test('handover without a connection leads to the modules, only where cameras are unplugged', async ({ page }) => {
  await start(page)
  await expect(card(page, 3)).toBeVisible()
  await expect(page.getByTestId('reservation-handover')).toHaveCount(1)
  await card(page, 2).getByTestId('reservation-handover').click()
  await expect(page).toHaveURL(new RegExp(`/xmpp/${SITE}$`))
})

test('handover while connected leads to the page of its module, and back', async ({ page }) => {
  await start(page, { login: true, path: `/xmpp/${SITE}` })
  await page.getByRole('button', { name: /connect/i }).first().click()
  await expect(page.getByText('handover', { exact: true }).first()).toBeVisible({ timeout: 15000 })
  await page.getByTestId('site-nav-reservations').click()
  await card(page, 2).getByTestId('reservation-handover').click()
  await expect(page).toHaveURL(new RegExp(`/xmpp/${SITE}/account/handover/handover$`))
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(card(page, 2)).toBeVisible()
})

test('a site without reservations has no entry and never asks for them', async ({ page }) => {
  let asked = 0
  page.on('request', (r) => void (asked += r.url().includes('/api/reservations/') ? 1 : 0))
  await start(page, { off: true, path: `/portal/${SITE}/schedule` })
  await expect(page.getByTestId('site-nav-schedule')).toBeVisible()
  await expect(page.getByTestId('schedule-empty')).toBeVisible()
  await expect(page.getByTestId('site-nav-reservations')).toHaveCount(0)
  expect(asked).toBe(0)
})

test('the schedule marks reserved time, and a tap leads to the page', async ({ page }) => {
  await start(page, { path: `/portal/${SITE}/schedule` })
  const band = page.getByTestId('schedule-reserved-2')
  await expect(band).toContainText('Reserved: Public night')
  await expect(page.getByTestId('schedule-warm-up')).toBeVisible()
  await expect(page.getByTestId('schedule-empty')).toHaveCount(0)
  await band.click()
  await expect(card(page, 2)).toBeVisible()
})

test.describe('on a phone in another time zone', () => {
  test.use({ timezoneId: 'America/Chicago' })
  test('the time at the telescope is shown too', async ({ page }) => {
    await start(page)
    await expect(card(page, 2)).toContainText('12:00 to 15:00')
    await expect(card(page, 2).getByTestId('reservation-site-time')).toHaveText('At the telescope: 19:00 to 22:00')
  })
})

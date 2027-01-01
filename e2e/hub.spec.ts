import { test, expect, type Page, type Route } from '@playwright/test'
import { CORS, KEYCLOAK, mockKeycloak } from './keycloakMock'

// The hub against a route-mocked Keycloak, two web-admins and one portal (the suite has no fixture
// for any of them, like e2e/admin.spec.ts). Needs no XMPP server.

const IAG = 'iag50srv.astro.physik.uni-goettingen.de'
const MONET = 'monet.saao.ac.za'
const IAG_ADMIN = `https://admin.${IAG}/api/`
const IAG_PORTAL = `https://observe.${IAG}/api/`
const IAG_WEATHER = `https://weather.${IAG}/api/`
const MONET_ADMIN = `https://admin.${MONET}/api/`

type Options = {
  // Milliseconds MONET South's `statuses` takes to answer.
  monetDelay?: number
  portalStatus?: number
  // What IAG50's weather API answers: 'good', 'bad', 'old' (the station stopped reporting) or an HTTP error status.
  weather?: 'good' | 'bad' | 'old' | number
  // The motion status IAG50's roof module published.
  roof?: string
}

const row = (name: string, status: string) => ({ name, status, stats: null, restarting: false })

// `roofs`: the motion status per host of a roof module, last changed 3 h ago (a module publishes on change); without it the web-admin has no `state/` (404).
async function mockAdmin(page: Page, api: string, modules: Record<string, unknown[]>, delay = 0, roofs?: Record<string, string>) {
  const hosts = Object.keys(modules).map((name) => ({ name, label: name }))
  await page.route(`${api}**`, async (route: Route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const url = new URL(request.url())
    if (url.pathname.endsWith('/app/')) {
      return route.fulfill({ headers: CORS, json: { api_version: 1, bearer: true, features: ['status'] } })
    }
    if (url.pathname.endsWith('/app/me/')) return route.fulfill({ headers: CORS, json: { username: 'tim', hosts } })
    if (url.pathname.endsWith('/statuses/')) {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
      const host = url.searchParams.get('host') ?? hosts[0]?.name ?? ''
      return route.fulfill({ headers: CORS, json: { modules: modules[host] ?? [], installed: {} } }).catch(() => {})
    }
    if (roofs && url.pathname.endsWith('/state/')) {
      const motion = roofs[url.searchParams.get('host') ?? '']
      const entries = motion
        ? [{ name: 'roof', process: 'roof', status: 'running', interfaces: ['IMotion', 'IRoof'], states: { IMotion: { status: motion } }, updated: { IMotion: Date.now() / 1000 - 3 * 3600 } }]
        : []
      return route.fulfill({ headers: CORS, json: { modules: entries } })
    }
    return route.fulfill({ status: 404, headers: CORS, json: {} })
  })
}

// What the portal sends for `schema/targets/` (names and fields as pyobs-core defines them).
const TARGET_SCHEMAS = {
  SiderealTarget: { properties: { name: { type: 'string', title: 'Name' }, ra: { type: 'number', title: 'Ra' }, dec: { type: 'number', title: 'Dec' } } },
  DynamicTarget: { properties: { name: { type: 'string', title: 'Name' }, picker: { $ref: '#/$defs/Picker' } } },
}

// What the portal has around now for the schedule: M31 running, focus runs before and after, one in the night before.
const scheduleStates: string[] = []
// Further completed focus runs: [minutes from now, minutes long].
const extraRows: [number, number][] = []
function scheduleRows(now: number) {
  const row = (id: number, task: string, state: string, from: number, minutes: number) => ({
    id, task, state, start: new Date(now + from * 60_000).toISOString(), end: new Date(now + (from + minutes) * 60_000).toISOString(),
    target: { name: task }, priority: 1.5, archive_url: null,
  })
  return [
    row(90, 'M33', 'completed', -24 * 60, 30),
    ...[-90, -72, -54, -36].map((m, i) => row(10 + i, 'FOCUS', 'completed', m, 2.4)),
    row(20, 'M33', 'failed', -30, 5),
    row(1, 'M31', 'in_progress', -10, 40),
    ...[31, 49, 67].map((m, i) => row(30 + i, 'FOCUS', 'pending', m, 3.4)),
    row(40, 'M33', 'pending', 75, 60),
    ...extraRows.map(([m, d], i) => row(200 + i, 'FOCUS', 'completed', m, d)),
  ]
}

// The bodies of the PATCH requests the portal mock received.
const patches: Record<string, unknown>[] = []
const posts: Record<string, unknown>[] = []
const created = new Set<string>()

async function mockPortal(page: Page, status = 200, now = Date.now()) {
  patches.length = 0
  posts.length = 0
  created.clear()
  scheduleStates.length = 0
  extraRows.length = 0
  const obs = (id: number, task: string, state: string, start: number, end: number) => ({ id, task, state, start: new Date(start).toISOString(), end: new Date(end).toISOString() })
  await page.route(`${IAG_PORTAL}**`, (route: Route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (status !== 200) return route.fulfill({ status, headers: CORS, json: { detail: 'no' } })
    const url = new URL(request.url())
    if (url.pathname.endsWith('/site/')) return route.fulfill({ headers: CORS, json: { latitude: 51.56, longitude: 9.94, elevation: 200 } })
    if (url.pathname.endsWith('/me/')) return route.fulfill({ headers: CORS, json: { username: 'tim', is_superuser: true } })
    if (request.method() === 'GET' && url.pathname.endsWith('/api/projects/')) {
      return route.fulfill({ headers: CORS, json: { count: 1, next: null, results: [{ code: 'galaxies', name: 'Galaxies', users: ['tim'], public: false }] } })
    }
    if (url.pathname.endsWith('/observations/')) {
      const state = url.searchParams.get('state')
      // The schedule asks for a time range, in the states it shows.
      if (url.searchParams.has('start_before') && state?.includes('completed')) {
        scheduleStates.push(state)
        const from = Date.parse(url.searchParams.get('end_after')!)
        const to = Date.parse(url.searchParams.get('start_before')!)
        const all = scheduleRows(now).filter((o) => Date.parse(o.end) >= from && Date.parse(o.start) <= to)
        return route.fulfill({ headers: CORS, json: { count: all.length, next: null, results: all } })
      }
      // An old observation the portal never closed comes first, as it orders by start: the hub must skip it.
      const rest = url.searchParams.has('start_before') && state === 'pending,in_progress'
      if (rest) return route.fulfill({ headers: CORS, json: { count: 1, next: null, results: [scheduleRows(now).find((o) => o.id === 1)] } })
      const stuck = obs(2, 'STALE', 'in_progress', now - 150 * 86_400_000, now - 150 * 86_400_000 + 600_000)
      const results = state === 'in_progress' ? [stuck, obs(1, 'M31', 'in_progress', now - 600_000, now + 600_000)] : []
      return route.fulfill({ headers: CORS, json: { count: results.length, results } })
    }
    const task = (id: string, name: string, active: boolean) => ({
      id, name, project: 'galaxies', duration: 1800, priority: 5, active, updated_at: new Date(now).toISOString(), script: {},
      constraints: [{ class: 'pyobs.robotic.scheduler.constraints.AirmassConstraint', max_airmass: 2 }], merits: [],
      target: { class: 'pyobs.robotic.scheduler.targets.SiderealTarget', name, ra: 10.68, dec: 41.27 },
    })
    if (request.method() === 'POST' && url.pathname.endsWith('/projects/galaxies/tasks/')) {
      const body = request.postDataJSON() as Record<string, unknown>
      posts.push(body)
      if (body.id === 'TAKEN') return route.fulfill({ status: 400, headers: CORS, json: { code: ['task with this code already exists.'] } })
      if (body.id === 'LOST') return route.fulfill({ status: 200, headers: CORS, contentType: 'text/plain', body: 'oops' })
      created.add(String(body.id))
      return route.fulfill({ status: 201, headers: CORS, json: { ...task(String(body.id), String(body.name), false), ...body } })
    }
    const made = /\/tasks\/([^/]+)\/$/.exec(url.pathname)?.[1]
    if (made && created.has(made)) return route.fulfill({ headers: CORS, json: task(made, 'Andromeda copy', false) })
    if (request.method() === 'PATCH' && url.pathname.endsWith('/tasks/M31/')) {
      const body = request.postDataJSON() as Record<string, unknown>
      patches.push(body)
      // accepted, but the answer is not JSON (a proxy in between): the app can't tell what happened
      if (body.priority === 1234) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/plain', body: 'oops' })
      if (body.priority === 9000) return route.fulfill({ status: 403, headers: CORS, json: { detail: 'You are not a member of project galaxies; public projects are read-only.' } })
      if ((body.target as { name?: string } | undefined)?.name === 'Rejected') {
        return route.fulfill({ status: 400, headers: CORS, json: { target: { name: ['Not allowed for this project.'] } } })
      }
      if (body.name === 'Too long') return route.fulfill({ status: 400, headers: CORS, json: { name: ['Ensure this field has no more than 30 characters.'] } })
      return route.fulfill({ headers: CORS, json: { ...task('M31', 'Andromeda', true), ...body } })
    }
    if (url.pathname.endsWith('/tasks/M31/')) return route.fulfill({ headers: CORS, json: task('M31', 'Andromeda', true) })
    if (url.pathname.endsWith('/schema/targets/')) return route.fulfill({ headers: CORS, json: TARGET_SCHEMAS })
    if (url.pathname.endsWith('/api/tasks/')) {
      const all = url.searchParams.get('all') === 'true'
      const results = [task('M31', 'Andromeda', true), ...(all ? [task('M33', 'Triangulum', false)] : [])]
      return route.fulfill({ headers: CORS, json: { count: results.length, next: null, results } })
    }
    return route.fulfill({ status: 404, headers: CORS, json: {} })
  })
}

// The portal with its observations around a given time, on top of the one of `mockSites`.
const mockPortalAt = (page: Page, now: number) => mockPortal(page, 200, now)

// The weather API needs no login: the requests are collected so the test can check that no token went along.
const weatherAuth: (string | undefined)[] = []

async function mockWeather(page: Page, mode: NonNullable<Options['weather']>) {
  weatherAuth.length = 0
  await page.route(`${IAG_WEATHER}**`, (route: Route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    weatherAuth.push(request.headers()['authorization'])
    if (typeof mode === 'number') return route.fulfill({ status: mode, headers: CORS, json: { detail: 'no' } })
    const bad = mode === 'bad'
    const time = new Date(Date.now() - (mode === 'old' ? 3 * 3600_000 : 60_000)).toISOString()
    return route.fulfill({
      headers: CORS,
      json: {
        time,
        good: !bad,
        sensors: { temp: { good: true, value: 3 }, wind: { good: !bad, value: 14 }, rain: { good: null, value: null } },
      },
    })
  })
}

async function mockSites(page: Page, options: Options = {}) {
  await mockKeycloak(page)
  await page.route(`https://${IAG}/.well-known/pyobs.json`, (route) =>
    route.fulfill({
      headers: CORS,
      json: {
        version: 1,
        name: 'IAG50',
        keycloak: KEYCLOAK,
        location: { latitude: 51.56, longitude: 9.94, timezone: 'Europe/Berlin' },
        services: [
          { type: 'admin', url: `https://admin.${IAG}/`, api: IAG_ADMIN },
          { type: 'portal', url: `https://observe.${IAG}/`, api: IAG_PORTAL },
          { type: 'weather', url: `https://weather.${IAG}/`, api: IAG_WEATHER },
        ],
      },
    }),
  )
  await page.route(`https://${MONET}/.well-known/pyobs.json`, (route) =>
    route.fulfill({
      headers: CORS,
      json: { version: 1, name: 'MONET South', keycloak: KEYCLOAK, services: [{ type: 'admin', url: `https://admin.${MONET}/`, api: MONET_ADMIN }] },
    }),
  )
  await mockAdmin(page, IAG_ADMIN, {
    iag50srv: [row('telescope', 'running'), row('dome', 'stopped'), row('_old', 'stopped')],
    iag50cam: [row('camera', 'failed')],
  }, 0, { iag50srv: options.roof ?? 'parked' })
  await mockAdmin(page, MONET_ADMIN, { Frontend: [row('a', 'running'), row('b', 'running')] }, options.monetDelay ?? 0)
  await mockPortal(page, options.portalStatus)
  await mockWeather(page, options.weather ?? 'good')
}

// A browser that has logged in before, with a saved login on each site (seeded in the 0.19.0 format and
// migrated to the site and login lists at the start).
async function seed(page: Page, options: { cache?: boolean; staleObservation?: boolean } = {}) {
  await page.addInitScript(
    ([iag, monet, cache, stale]) => {
      localStorage.setItem('pyobs_keycloak_used', '1')
      // the hub and the portal screens are app only; this turns them on in the dev server
      localStorage.setItem('pyobs_app_features', '1')
      if (!localStorage.getItem('pyobs_profiles')) {
        const profile = (id: string, label: string, domain: string) => ({ id, label, domain, xmpp: { jid: `tim@${domain}` }, services: {} })
        localStorage.setItem('pyobs_profiles', JSON.stringify([profile('p1', 'IAG50', iag!), profile('p2', 'MONET South', monet!)]))
        localStorage.setItem('pyobs_active_profile', 'p1')
        if (stale) {
          // an observation the portal said was running months ago, still in the cache
          const day = 86_400_000
          const observation = {
            current: { task: 'STALE', name: 'Stale Observation', start: Date.now() - 150 * day, end: Date.now() - 150 * day + 600_000 },
            next: null,
            superuser: true,
            at: Date.now() - 60_000,
          }
          localStorage.setItem('pyobs_hub_cache', JSON.stringify({ [iag!]: { hosts: [], observation } }))
        } else if (cache) {
          const counts = { total: 3, running: 3, problems: 0, stopped: 0 }
          localStorage.setItem(
            'pyobs_hub_cache',
            JSON.stringify({ [monet!]: { hosts: [{ name: 'Frontend', label: 'Frontend', counts, at: Date.now() - 60_000 }] } }),
          )
        }
      }
    },
    [IAG, MONET, options.cache ? '1' : '', options.staleObservation ? '1' : ''],
  )
}

const card = (page: Page, domain: string) => page.getByTestId(`hub-card-${domain}`)

test('the start screen of a signed-in browser is the hub, with both sites filled', async ({ page }) => {
  await seed(page)
  await mockSites(page)
  await page.goto('/')
  await expect(page).toHaveURL(/\/hub$/)

  const iag = card(page, IAG)
  await expect(iag.getByText('IAG50', { exact: true })).toBeVisible({ timeout: 15000 })
  await expect(iag.getByText('1 failed')).toBeVisible()
  // the failed module is named in the card, with its host (the site has two)
  await expect(iag.getByTestId('hub-failed-list')).toContainText('camera')
  await expect(iag.getByText('1 running')).toBeVisible()
  // `_old` is deactivated and left out of the counts
  await expect(iag.getByText('1 stopped')).toBeVisible()
  await expect(iag.getByText(/Now: Andromeda \(until \d\d:\d\d\)/)).toBeVisible()
  await expect(iag).not.toContainText('STALE')
  await expect(iag.getByTestId('hub-weather')).toHaveText('Weather: good')
  await expect(iag.getByTestId('hub-roof')).toHaveText('Roof: closed')
  // the weather API is public: no login token goes to it
  expect(weatherAuth.length).toBeGreaterThan(0)
  expect(weatherAuth.every((h) => h === undefined)).toBe(true)
  await expect(iag.getByText(/\d\d:\d\d\s+(day|twilight|night)/)).toBeVisible()

  const monet = card(page, MONET)
  await expect(monet.getByText('MONET South')).toBeVisible()
  await expect(monet.getByText('2 running')).toBeVisible()
  // no portal service in that site file: no observation row
  await expect(monet.getByText(/Now:|Next:|No observation/)).toHaveCount(0)
  // a web-admin without `state/` has no roof row
  await expect(monet.getByTestId('hub-roof')).toHaveCount(0)
})

test('a site shows its logo on the hub and its overview, without one or if it fails its initials', async ({ page }) => {
  await seed(page)
  await mockSites(page)
  let missing = false
  await page.route(`https://${MONET}/.well-known/pyobs.json`, (route) =>
    route.fulfill({
      headers: CORS,
      json: { version: 1, name: 'MONET South', logo: `https://${MONET}/logo.svg`, keycloak: KEYCLOAK, services: [{ type: 'admin', url: `https://admin.${MONET}/`, api: MONET_ADMIN }] },
    }),
  )
  await page.route(`https://${MONET}/logo.svg`, (route) =>
    missing
      ? route.fulfill({ status: 404, body: 'Not found' })
      : route.fulfill({ headers: { 'cache-control': 'no-store' }, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><rect width="9" height="9" fill="#328bff"/></svg>' }),
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/hub')
  const monet = card(page, MONET)
  await expect(monet.getByTestId('site-logo')).toBeVisible()
  await expect(card(page, IAG).getByTestId('site-initials')).toHaveText('IA')
  await expect(monet.getByTestId('site-logo')).toHaveJSProperty('complete', true)
  await shot(page, 'logo-hub')
  await monet.click()
  await expect(page.locator('header').getByTestId('site-logo')).toBeVisible()
  expect(await page.locator('html').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  await shot(page, 'logo-overview')

  missing = true
  await page.goto('/hub')
  await expect(monet.getByTestId('site-initials')).toHaveText('MS')
})

for (const width of [360, 412]) {
  test(`the header stays in place on all pages of a site, ${width} px`, async ({ page }) => {
    await seed(page)
    await mockSites(page)
    const service = (type: string, more = {}) => ({ type, url: `https://${type}.${IAG}/`, api: `https://${type}.${IAG}/api/`, ...more })
    await page.route(`https://${IAG}/.well-known/pyobs.json`, (route) =>
      route.fulfill({
        headers: CORS,
        json: {
          version: 1, name: 'IAG50', keycloak: KEYCLOAK, location: { latitude: 51.56, longitude: 9.94, timezone: 'Europe/Berlin' },
          services: [
            service('admin'), service('weather'), { ...service('portal', { reservations: true }), api: IAG_PORTAL }, service('archive', { site: 'iag50' }), service('pipeline', { site: 'iag50' }),
            { type: 'webcam', name: 'Inside', url: `https://${IAG}/webcams/inside` },
          ],
        },
      }),
    )
    for (const name of ['archive', 'pipeline']) await page.route(`https://${name}.${IAG}/**`, (route) => route.fulfill({ status: 404, headers: CORS, json: {} }))
    await page.route(`https://${IAG}/webcams/**`, (route) => route.fulfill({ status: 504, body: 'no' }))
    await page.setViewportSize({ width, height: 800 })
    // Events and Shell are only there with an XMPP login.
    await page.addInitScript((jid) => localStorage.setItem('pyobs_xmpp_logins', JSON.stringify([{ jid }])), `tim@${IAG}`)
    await page.goto(`/site/${IAG}`)

    const header = page.locator('header')
    const places = async () => {
      const at: Record<string, unknown> = {}
      for (const [name, part] of Object.entries({
        header, back: header.getByRole('button', { name: 'Back' }), logo: header.getByTestId('site-initials'), connection: header.getByTestId('connection'),
      })) at[name] = await part.boundingBox()
      const title = (await header.getByRole('heading').boundingBox())!
      return { ...at, title: [title.x, title.y, title.height] }
    }
    await expect(page.getByTestId('site-nav-webcams')).toBeAttached({ timeout: 15000 })
    const first = await places()
    for (const [tab, title] of Object.entries({
      logs: 'Logs', xmpp: 'Modules', events: 'Events', shell: 'Shell', schedule: 'Schedule', tasks: 'Tasks', reservations: 'Reservations', archive: 'Archive', reduction: 'Reduction', weather: 'Weather', webcams: 'Webcams', overview: 'Overview',
    })) {
      await page.getByTestId(`site-nav-${tab}`).click()
      await expect(header.getByRole('heading')).toHaveText(title)
      await expect(header.getByTestId('header-site')).toHaveText('IAG50')
      expect(await places(), tab).toEqual(first)
      expect(await header.getByRole('heading').evaluate((e) => e.scrollWidth <= e.clientWidth), `${tab} is cut off`).toBe(true)
      await shot(page, `header-${width}-${tab}`)
    }
  })
}

test('changing the login server on the hub says nothing about missing admin screens', async ({ page }) => {
  await seed(page)
  await mockSites(page)
  // IAG50's web-admin refuses the token, which ends the login while the hub is shown.
  await page.route(`${IAG_ADMIN}app/me/`, (route) =>
    route.request().method() === 'OPTIONS' ? route.fallback() : route.fulfill({ status: 401, headers: CORS, json: {} }),
  )
  await page.goto('/hub')
  await expect(page.getByText('Your login has ended')).toBeVisible({ timeout: 15000 })

  // Without a login server no site may get a token: only what needs none is left of the card.
  await page.getByTestId('login-server-change').click()
  await expect(card(page, IAG)).toHaveCount(0)
  await expect(page.getByText('Your login has ended')).toBeVisible()
  await expect(page.getByTestId(`plain-card-${IAG}`)).toBeVisible()
})

test('an open roof is shown as open', async ({ page }) => {
  await seed(page)
  await mockSites(page, { roof: 'positioned' })
  await page.goto('/')
  await expect(card(page, IAG).getByTestId('hub-roof')).toHaveText('Roof: open', { timeout: 15000 })
})

test('a cached observation that is long over is not shown as running', async ({ page }) => {
  await seed(page, { staleObservation: true })
  // the portal does not answer, so the cached observation is what the card has
  await mockSites(page, { portalStatus: 500 })
  await page.goto('/hub')
  const iag = card(page, IAG)
  await expect(iag.getByText('IAG50', { exact: true })).toBeVisible({ timeout: 15000 })
  await expect(iag.getByText(/No observation planned/)).toBeVisible()
  await expect(iag).not.toContainText('Stale Observation')
  await expect(iag).not.toContainText('Now:')
})

test('bad weather names the sensor types', async ({ page }) => {
  await seed(page)
  await mockSites(page, { weather: 'bad' })
  await page.goto('/hub')
  await expect(card(page, IAG).getByTestId('hub-weather')).toHaveText('Weather: bad (wind)', { timeout: 15000 })
})

test('a station that stopped reporting is shown as old, not as good', async ({ page }) => {
  await seed(page)
  await mockSites(page, { weather: 'old' })
  await page.goto('/hub')
  const line = card(page, IAG).getByTestId('hub-weather')
  await expect(line).toContainText('Weather: good, last reading 3 h ago', { timeout: 15000 })
  await expect(line).toHaveClass(/text-light/)
})

test('a failing weather API says so and leaves the module counts alone', async ({ page }) => {
  await seed(page)
  await mockSites(page, { weather: 503 })
  await page.goto('/hub')
  await expect(card(page, IAG).getByTestId('hub-weather')).toHaveText('Weather: no answer.', { timeout: 15000 })
  await expect(card(page, IAG).getByText('1 running')).toBeVisible()
})

const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })))
const nav = (page: Page, tab: string) => page.getByTestId(`site-nav-${tab}`)

test('a card has no buttons, a tap opens the overview, and the bar leads to the services and back', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await seed(page)
  await mockSites(page)
  await page.goto('/hub')
  await expect(card(page, IAG).getByText('1 running')).toBeVisible({ timeout: 15000 })
  await expect(card(page, IAG).getByRole('button')).toHaveCount(0)
  await expect(page.getByTestId('site-nav')).toHaveCount(0)
  await shot(page, 'hub')
  await card(page, IAG).getByTestId('hub-weather').click()
  await expect(page).toHaveURL(new RegExp(`/site/${IAG}$`))

  await expect(page.getByTestId('overview-observation')).toContainText('Now: Andromeda')
  await expect(page.getByTestId('overview-last')).toContainText('Last: ')
  await expect(page.getByTestId('overview-weather')).toContainText('Weather: good')
  await expect(page.getByTestId('overview-roof')).toHaveText('Roof: closed')
  await expect(page.getByTestId('overview-modules')).toContainText('camera')
  // the modules and logs for the saved login, and one entry per service in the site file: no archive, no webcams
  await expect(page.getByTestId('site-nav').getByRole('button')).toHaveText(['Overview', 'Logs', 'Modules', 'Events', 'Shell', 'Schedule', 'Tasks', 'Weather'])
  await expect(nav(page, 'overview')).toHaveAttribute('aria-current', 'page')
  expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true)
  await shot(page, 'overview')

  // from service to service, then back: the overview, not the service before
  await nav(page, 'schedule').click()
  await expect(page).toHaveURL(/schedule$/)
  await nav(page, 'weather').click()
  await expect(page).toHaveURL(/site-weather/)
  await nav(page, 'xmpp').click()
  await expect(page).toHaveURL(new RegExp(`/xmpp/${IAG}$`))
  await expect(nav(page, 'xmpp')).toHaveAttribute('aria-current', 'page')
  // a detail page has no bar, and its "Back" does not add a step
  await page.getByText('telescope').click()
  await expect(page.getByLabel('Module', { exact: true }).locator('option:checked')).toHaveText('telescope')
  await expect(page.getByTestId('site-nav')).toHaveCount(0)
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(new RegExp(`/xmpp/${IAG}$`))
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(new RegExp(`/site/${IAG}$`))
  await nav(page, 'schedule').click()
  await nav(page, 'overview').click()
  await expect(page).toHaveURL(new RegExp(`/site/${IAG}$`))
  // the same with Android's back
  await page.getByTestId('overview-modules').click()
  await expect(page).toHaveURL(new RegExp(`/xmpp/${IAG}$`))
  await page.goBack()
  await expect(page).toHaveURL(new RegExp(`/site/${IAG}$`))
  await page.goBack()
  await expect(page).toHaveURL(/\/hub$/)
})

test('a service opened directly leads back to the overview and the hub', async ({ page }) => {
  await page.setViewportSize({ width: 823, height: 1024 })
  await seed(page)
  await mockSites(page)
  await page.goto(`/portal/${IAG}/tasks/M31`)
  await page.getByRole('button', { name: 'Back' }).click({ timeout: 15000 })
  await expect(page).toHaveURL(new RegExp(`/portal/${IAG}$`))
  // the last row is not under the bar
  await page.getByText('Andromeda').scrollIntoViewIfNeeded()
  await shot(page, 'tablet')
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(new RegExp(`/site/${IAG}$`))
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(/\/hub$/)
  // a site that is not on the hub has no overview
  await page.goto('/site/unknown.example')
  await expect(page.getByTestId('overview-unknown')).toBeVisible()
  await expect(page.getByTestId('site-nav')).toHaveCount(0)
})

test('a site that answers slowly shows its last state greyed, while the other card is complete', async ({ page }) => {
  await seed(page, { cache: true })
  await mockSites(page, { monetDelay: 14_000 })
  await page.goto('/hub')

  // MONET South has its last state at once, IAG50 is complete long before MONET answers.
  const monet = card(page, MONET)
  await expect(monet.getByText('3 running')).toBeVisible()
  await expect(card(page, IAG).getByText('1 running')).toBeVisible({ timeout: 15000 })
  await expect(monet).not.toHaveClass(/opacity-50/)

  // After the 10 s cap for `statuses`: the old counts stay, greyed, with a note.
  await expect(monet.getByText(/^No answer\./)).toBeVisible({ timeout: 20000 })
  // Every host failed, so the card says it once and does not repeat it per host.
  await expect(monet.getByText(/Frontend: no answer/)).toHaveCount(0)
  await expect(monet).toHaveClass(/opacity-50/)
  await expect(monet.getByText('3 running')).toBeVisible()
  await expect(card(page, IAG).getByText('1 running')).toBeVisible()
})

test('a portal that says 401 shows no access and leaves the login and the module counts alone', async ({ page }) => {
  await seed(page)
  await mockSites(page, { portalStatus: 401 })
  await page.goto('/hub')

  const iag = card(page, IAG)
  await expect(iag.getByText('No portal access for your account at IAG50.')).toBeVisible({ timeout: 15000 })
  await expect(iag.getByText('1 running')).toBeVisible()
  await expect(page).toHaveURL(/\/hub$/)
  await expect(page.getByText('Signed in as')).toBeVisible()
  await expect(page.getByText('Your login has ended')).toHaveCount(0)
})

test('a browser that never signed in with Keycloak still starts on the XMPP login', async ({ page }) => {
  await page.addInitScript(
    ([iag]) => {
      const profile = { id: 'p1', label: 'IAG50', domain: iag, xmpp: { jid: `tim@${iag}` }, services: {} }
      localStorage.setItem('pyobs_profiles', JSON.stringify([profile]))
      localStorage.setItem('pyobs_active_profile', 'p1')
    },
    [IAG],
  )
  await mockSites(page)
  await page.goto('/')
  // The migrated label is on the site and on its login.
  await expect(page.getByText('IAG50', { exact: true }).first()).toBeVisible()
  await expect(page).not.toHaveURL(/\/hub/)
})

test('sites without services the app can show are on the start screen too', async ({ page }) => {
  await seed(page)
  await mockSites(page)
  await page.route(`https://${IAG}/.well-known/pyobs.json`, (route) => route.fulfill({ headers: CORS, json: { version: 1, name: 'IAG50', services: [] } }))
  await page.route(`https://${MONET}/.well-known/pyobs.json`, (route) => route.fulfill({ headers: CORS, json: { version: 1, name: 'MONET', services: [] } }))
  await page.goto('/')
  await expect(page).toHaveURL(/\/hub$/)
  await expect(page.getByTestId(`plain-card-${IAG}`)).toContainText('IAG50')
  await expect(page.getByTestId(`plain-card-${MONET}`)).toContainText('Tap to connect (XMPP)')
})

test('the start screen works without the login, and the list of the login screen leads to it', async ({ page }) => {
  await seed(page)
  await mockSites(page)
  // The silent login was tried already, and has failed.
  await page.addInitScript(() => sessionStorage.setItem('pyobs_keycloak_silent_tried', '1'))
  for (const path of ['/', '/hub', '/login']) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/hub$/)
  }
  await expect(page.getByText('Your login has ended')).toBeVisible()
  await expect(card(page, IAG)).toBeVisible()
  await page.getByRole('button', { name: 'Add a site' }).click()
  await expect(page.getByText('New site')).toBeVisible()
  await shot(page, 'hub-add')
  await page.getByRole('button', { name: 'Cancel' }).click()

  // A label is used instead of the name in the site file.
  await page.getByTestId(`edit-${IAG}`).click()
  await page.getByPlaceholder('IAG50').fill('Half a metre')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(card(page, IAG).getByRole('heading')).toHaveText('Half a metre')
})

for (const viewport of [
  { name: 'phone', width: 390, height: 844, sideBySide: false },
  { name: 'desktop', width: 1280, height: 800, sideBySide: true },
]) {
  test(`the layout fits on a ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await seed(page)
    await mockSites(page)
    await page.goto('/hub')
    await expect(card(page, IAG).getByText('1 running')).toBeVisible({ timeout: 15000 })
    await expect(card(page, MONET).getByText('2 running')).toBeVisible()

    const noOverflow = await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    expect(noOverflow).toBe(true)
    const first = await card(page, IAG).boundingBox()
    const second = await card(page, MONET).boundingBox()
    expect(first && second).toBeTruthy()
    // two columns on a desktop, stacked on a phone
    if (viewport.sideBySide) expect(Math.abs((first?.y ?? 0) - (second?.y ?? 0))).toBeLessThan(2)
    else expect((second?.y ?? 0) > (first?.y ?? 0) + (first?.height ?? 0) - 1).toBe(true)
  })
}

test('the tasks of a site are listed, and a task opens', async ({ page }) => {
  await seed(page)
  await mockSites(page)
  await page.goto('/hub')
  await card(page, IAG).click()
  await page.getByTestId('site-nav-tasks').click()
  await expect(page).toHaveURL(/\/portal\/iag50srv/)
  await expect(page.getByTestId('portal-task-M31')).toBeVisible()
  await expect(page.getByTestId('portal-task-M33')).toHaveCount(0)
  await page.getByLabel('Inactive too').check()
  await expect(page.getByTestId('portal-task-M33')).toBeVisible()
  await page.getByTestId('portal-task-M31').click()
  const detail = page.getByTestId('portal-task')
  await expect(detail).toContainText('galaxies')
  await expect(page.getByLabel('Duration (min)')).toHaveValue('30')
  await expect(detail).toContainText('AirmassConstraint')
  await expect(detail).toContainText('RA 10.6800')
})

test('a task is changed with only the changed fields, and a refusal is shown', async ({ page }) => {
  await seed(page)
  await mockSites(page)
  await page.goto('/portal/' + IAG + '/tasks/M31')
  const save = page.getByTestId('portal-save')
  await expect(page.locator('#t-name')).toHaveValue('Andromeda')
  await expect(save).toBeDisabled()
  await page.getByLabel('Priority').fill('7')
  // Save only lists the changes, nothing is sent until they are confirmed
  await save.click()
  await expect(page.getByTestId('portal-confirm')).toContainText('Priority: 5 → 7')
  await expect(page.getByTestId('portal-confirm')).toContainText('This task is active')
  await page.getByTestId('portal-confirm-no').click()
  await expect(page.getByTestId('portal-confirm')).toHaveCount(0)
  expect(patches).toHaveLength(0)
  // typing again closes an open list
  await save.click()
  await page.getByLabel('Priority').fill('8')
  await expect(page.getByTestId('portal-confirm')).toHaveCount(0)
  await page.getByLabel('Priority').fill('7')
  await save.click()
  await page.getByTestId('portal-confirm-yes').click()
  await expect(page.getByTestId('portal-notice')).toHaveText('Saved.')
  expect(patches).toEqual([{ priority: 7 }])
  await expect(save).toBeDisabled()

  await page.getByLabel('Priority').fill('9000')
  await save.click()
  await page.getByTestId('portal-confirm-yes').click()
  await expect(page.getByTestId('portal-notice')).toContainText('not a member of project galaxies')

  await page.getByLabel('Priority').fill('7')
  await page.locator('#t-name').fill('Too long')
  await save.click()
  await page.getByTestId('portal-confirm-yes').click()
  await expect(page.getByTestId('portal-form')).toContainText('no more than 30 characters')

  // a value the app can see is wrong is not sent
  await page.locator('#t-name').fill('')
  await expect(save).toBeDisabled()
  expect(patches).toHaveLength(3)
})

test('the target is changed with hours and degrees, the whole target is sent, a refusal is shown', async ({ page }) => {
  await seed(page)
  await mockSites(page)
  await page.goto('/portal/' + IAG + '/tasks/M31')
  const save = page.getByTestId('portal-target-save')
  await expect(page.getByTestId('target-ra')).toHaveValue('00:42:43.20')
  await expect(page.getByTestId('target-dec')).toHaveValue('+41:16:12.0')
  await expect(page.getByTestId('target-note-ra')).toHaveText('10.68° = 00:42:43.20')
  await expect(save).toBeDisabled()

  // a value that is no angle is not sent
  await page.getByTestId('target-ra').fill('25h')
  await expect(page.getByTestId('portal-target-form')).toContainText('RA from 0 to 360')
  await expect(save).toBeDisabled()

  await page.getByTestId('target-ra').fill('00:42:44.3')
  await page.getByTestId('target-dec').fill('+41:16:09')
  await expect(page.getByTestId('target-note-ra')).toHaveText('10.68458333° = 00:42:44.30')
  await save.click()
  await expect(page.getByTestId('portal-confirm')).toContainText('RA: 00:42:43.20 → 00:42:44.30')
  expect(patches).toHaveLength(0)
  await page.getByTestId('portal-confirm-yes').click()
  await expect(page.getByTestId('portal-target-notice')).toHaveText('Target saved.')
  expect(patches).toEqual([
    { target: { class: 'pyobs.robotic.scheduler.targets.SiderealTarget', name: 'Andromeda', ra: 10.68458333, dec: 41.26916667 } },
  ])
  await expect(page.getByTestId('portal-task')).toContainText('RA 10.6846')

  await page.getByTestId('target-name').fill('Rejected')
  await save.click()
  await page.getByTestId('portal-confirm-yes').click()
  await expect(page.getByTestId('portal-target-notice')).toContainText('Not allowed for this project.')
  expect(patches).toHaveLength(2)
})

test('the target stays read only when the portal has no schema for it', async ({ page }) => {
  await seed(page)
  await mockSites(page)
  await page.route(`${IAG_PORTAL}schema/targets/`, (route: Route) =>
    route.request().method() === 'OPTIONS' ? route.fulfill({ status: 204, headers: CORS }) : route.fulfill({ status: 404, headers: CORS, json: {} }),
  )
  await page.goto('/portal/' + IAG + '/tasks/M31')
  await expect(page.getByTestId('portal-task')).toContainText('RA 10.6800')
  await expect(page.getByTestId('portal-target-form')).toHaveCount(0)
})

test('a write without a readable answer reloads the task and is not sent again', async ({ page }) => {
  await seed(page)
  await mockSites(page)
  await page.goto('/portal/' + IAG + '/tasks/M31')
  await page.getByLabel('Priority').fill('1234')
  await page.getByTestId('portal-save').click()
  await page.getByTestId('portal-confirm-yes').click()
  await expect(page.getByTestId('portal-notice')).toContainText('No clear answer')
  // what the portal has now (the mock did not keep the change), and no second request
  await expect(page.getByLabel('Priority')).toHaveValue('5')
  expect(patches).toEqual([{ priority: 1234 }])
})

test('a task is duplicated as an inactive copy, and a taken code is refused', async ({ page }) => {
  await seed(page)
  await mockSites(page)
  await page.goto('/portal/' + IAG + '/tasks/M31')
  await page.getByTestId('portal-copy').click()
  const save = page.getByTestId('portal-copy-save')
  await expect(page.getByLabel('New name')).toHaveValue('Andromeda copy')
  await expect(save).toBeDisabled()

  await page.getByLabel('New code').fill('TAKEN')
  await save.click()
  await expect(page.getByTestId('portal-copy-form')).toContainText('already exists')
  await expect(page).toHaveURL(/tasks\/M31$/)

  await page.getByLabel('New code').fill('M31b')
  await save.click()
  await expect(page).toHaveURL(/tasks\/M31b\?copied=1/)
  await expect(page.getByTestId('portal-notice')).toContainText('inactive')
  await expect(page.getByRole('switch', { name: 'Active' })).not.toBeChecked()
  expect(posts.at(-1)).toMatchObject({ id: 'M31b', name: 'Andromeda copy', project: 'galaxies', active: false })
})

// Into the task the way a user gets there, so that there is a page to go back to.
async function openTaskFromList(page: Page) {
  await seed(page)
  await mockSites(page)
  await page.goto('/hub')
  await card(page, IAG).click()
  await page.getByTestId('site-nav-tasks').click()
  await page.getByTestId('portal-task-M31').click()
  await expect(page.locator('#t-name')).toHaveValue('Andromeda')
}
const LIST = new RegExp(`/portal/${IAG}$`)

test('leaving a task asks only when something was changed, and not after saving', async ({ page }) => {
  await page.setViewportSize({ width: 823, height: 1316 })
  await openTaskFromList(page)
  const question = page.getByTestId('discard-changes')
  const priority = page.getByLabel('Priority')
  await priority.fill('7')
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(question).toContainText('Discard changes?')
  await expect(page.getByTestId('discard-no')).toBeFocused()
  await page.getByTestId('discard-no').click()
  await expect(question).toHaveCount(0)
  await expect(page).toHaveURL(/tasks\/M31$/)
  await expect(priority).toHaveValue('7')
  // typed back to what is saved: nothing to lose
  await priority.fill('5')
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(LIST)

  await page.getByTestId('portal-task-M31').click()
  await priority.fill('7')
  await page.getByTestId('portal-save').click()
  await page.getByTestId('portal-confirm-yes').click()
  await expect(page.getByTestId('portal-notice')).toContainText('Saved')
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(LIST)
  await expect(question).toHaveCount(0)
})

test("Android's back asks too, stays on the page, and leads where it would have", async ({ page }) => {
  await page.setViewportSize({ width: 823, height: 1316 })
  await openTaskFromList(page)
  const question = page.getByTestId('discard-changes')
  // a part of the page with a draft of its own
  const name = page.getByTestId('portal-target-form').getByLabel('Name')
  await name.fill('M31 core')
  const back = () => page.evaluate('history.back()')
  await back()
  await expect(question).toBeVisible()
  await expect(page).toHaveURL(/tasks\/M31$/)
  // back again closes the question, as it does with any dialog
  await back()
  await expect(question).toHaveCount(0)
  await expect(page).toHaveURL(/tasks\/M31$/)
  await back()
  await expect(question).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(question).toHaveCount(0)
  await expect(name).toHaveValue('M31 core')
  await back()
  await page.getByTestId('discard-yes').click()
  await expect(page).toHaveURL(LIST)
  // the history is what it was: one more back is the overview
  await back()
  await expect(page).toHaveURL(new RegExp(`/site/${IAG}$`))
})

test('with a keyboard the focus goes back to the field after the question', async ({ page }) => {
  await openTaskFromList(page)
  await page.getByLabel('Priority').fill('7')
  await page.evaluate('history.back()')
  await page.getByTestId('discard-no').click()
  await expect(page.getByLabel('Priority')).toBeFocused()
})

test.describe('on a touch screen', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  test('the question does not open the keyboard again', async ({ page }) => {
    await openTaskFromList(page)
    expect(await page.evaluate("matchMedia('(pointer: coarse)').matches")).toBe(true)
    const priority = page.getByLabel('Priority')
    await priority.fill('7')
    await page.evaluate('history.back()')
    await page.getByTestId('discard-no').tap()
    await expect(page.getByTestId('discard-changes')).toHaveCount(0)
    await expect(priority).toHaveValue('7')
    await expect(priority).not.toBeFocused()
  })
})

test('saving one part of a task keeps what was typed in the target', async ({ page }) => {
  await openTaskFromList(page)
  const name = page.getByTestId('portal-target-form').getByLabel('Name')
  await name.fill('M31 core')
  await page.getByLabel('Priority').fill('7')
  await page.getByTestId('portal-save').click()
  await page.getByTestId('portal-confirm-yes').click()
  await expect(page.getByTestId('portal-notice')).toContainText('Saved')
  await expect(name).toHaveValue('M31 core')
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByTestId('discard-changes')).toBeVisible()
})

test('going straight to another task asks too', async ({ page }) => {
  await openTaskFromList(page)
  // No page has such a link yet.
  const open = (id: string) =>
    page.evaluate(`void document.querySelector('#app').__vue_app__.config.globalProperties.$router.push('/portal/${IAG}/tasks/${id}')`)
  await page.getByLabel('Priority').fill('7')
  await open('M33')
  await page.getByTestId('discard-no').click()
  await expect(page).toHaveURL(/tasks\/M31$/)
  await expect(page.getByLabel('Priority')).toHaveValue('7')
  await open('M33')
  await page.getByTestId('discard-yes').click()
  await expect(page).toHaveURL(/tasks\/M33$/)
})

test('a copy of a changed task asks before it is made', async ({ page }) => {
  await openTaskFromList(page)
  const before = posts.length
  await page.getByLabel('Priority').fill('7')
  await page.getByTestId('portal-copy').click()
  await page.getByLabel('New code').fill('M31c')
  await page.getByTestId('portal-copy-save').click()
  await expect(page.getByTestId('discard-changes')).toContainText('made from the saved task')
  await page.getByTestId('discard-no').click()
  expect(posts.length).toBe(before)
  await page.getByTestId('portal-copy-save').click()
  await page.getByTestId('discard-yes').click()
  await expect(page).toHaveURL(/tasks\/M31c\?copied=1/)
  await expect(page.getByTestId('discard-changes')).toHaveCount(0)
  expect(posts.length).toBe(before + 1)
})

test('a new task asks once something was typed', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await seed(page)
  await mockSites(page)
  await page.goto(`/portal/${IAG}`)
  const add = page.getByTestId('portal-new-task')
  await add.click()
  // the only project is already filled in, that is not the user's
  await expect(page.getByTestId('new-project')).toHaveValue('galaxies')
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(LIST)
  await add.click()
  await page.getByLabel('Code').fill('M99')
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByTestId('discard-changes')).toBeVisible()
  expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true)
  await shot(page, 'discard-phone')
  await page.getByTestId('discard-yes').click()
  await expect(page).toHaveURL(LIST)
})

const rail = (page: Page) => page.locator('.site-nav.rail')
const fits = (page: Page) => page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')

for (const [name, width, height, wide] of [
  ['phone', 390, 844, false],
  ['phone-landscape', 844, 390, false],
  ['tablet', 823, 1316, true],
  ['tablet-landscape', 1316, 823, true],
  ['smallest-split', 992, 700, true],
] as const) {
  test(`the navigation on a ${name}: a bar, or a rail on the pages behind too`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openTaskFromList(page)
    await expect(page.getByTestId('site-nav')).toHaveCount(wide ? 1 : 0)
    await expect(rail(page)).toHaveCount(wide ? 1 : 0)
    if (wide) await expect(nav(page, 'tasks')).toHaveAttribute('aria-current', 'page')
    expect(await fits(page)).toBe(true)
    await shot(page, `task-${name}`)
    for (const [tab, path] of [['tasks', `/portal/${IAG}`], ['schedule', `/portal/${IAG}/schedule`], ['overview', `/site/${IAG}`], ['weather', `/site-weather/${IAG}`], ['logs', `/logs/${IAG}`], ['xmpp', `/xmpp/${IAG}`]] as const) {
      if (wide || tab !== 'tasks') await nav(page, tab).click()
      else await page.getByRole('button', { name: 'Back' }).click()
      await expect(page).toHaveURL(new RegExp(`${path}$`))
      await expect(page.getByTestId('site-nav')).toHaveCount(1)
      await expect(rail(page)).toHaveCount(wide ? 1 : 0)
      await expect(nav(page, tab)).toBeInViewport({ ratio: 1 })
      expect(await fits(page)).toBe(true)
      if (wide) {
        const [bar, title] = [await rail(page).boundingBox(), await page.getByRole('button', { name: 'Back' }).boundingBox()]
        // The arrow sticks out 11 px, its tap area must not be under the rail.
        expect(title!.x).toBeGreaterThanOrEqual(bar!.x + bar!.width - 11)
      }
      await shot(page, `${tab}-${name}`)
    }
  })
}

test('from a task the rail leads to another service, and back is the overview', async ({ page }) => {
  await page.setViewportSize({ width: 1316, height: 823 })
  await openTaskFromList(page)
  await nav(page, 'weather').click()
  await expect(page).toHaveURL(/site-weather/)
  await page.evaluate('history.back()')
  await expect(page).toHaveURL(new RegExp(`/site/${IAG}$`))
  await page.evaluate('history.back()')
  await expect(page).toHaveURL(/\/hub$/)
})

test('the rail asks before unsaved changes are lost, once', async ({ page }) => {
  await page.setViewportSize({ width: 1316, height: 823 })
  await openTaskFromList(page)
  await page.getByLabel('Priority').fill('7')
  await nav(page, 'weather').click()
  await page.getByTestId('discard-no').click()
  await expect(page).toHaveURL(/tasks\/M31$/)
  await expect(page.getByLabel('Priority')).toHaveValue('7')
  await nav(page, 'weather').click()
  await page.getByTestId('discard-yes').click()
  await expect(page).toHaveURL(/site-weather/)
  await expect(page.getByTestId('discard-changes')).toHaveCount(0)
  await page.evaluate('history.back()')
  await expect(page).toHaveURL(new RegExp(`/site/${IAG}$`))
})

test('the rail works on a task opened directly, and rotating or the keyboard keeps what was typed', async ({ page }) => {
  await page.setViewportSize({ width: 1316, height: 823 })
  await seed(page)
  await mockSites(page)
  await page.goto(`/portal/${IAG}/tasks/M31`)
  const priority = page.getByLabel('Priority')
  await priority.fill('7')
  await expect(rail(page)).toBeVisible()
  // the keyboard opens
  await page.setViewportSize({ width: 1316, height: 440 })
  await expect(rail(page)).toBeVisible()
  await page.setViewportSize({ width: 1316, height: 823 })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByTestId('site-nav')).toHaveCount(0)
  await expect(priority).toHaveValue('7')
  await page.setViewportSize({ width: 823, height: 1316 })
  await expect(rail(page)).toBeVisible()
  await expect(priority).toHaveValue('7')
  await priority.fill('5')
  await nav(page, 'tasks').click()
  await expect(page).toHaveURL(LIST)
})

const tasks = (page: Page) => page.getByTestId('split-list')
const markedTask = (page: Page) => tasks(page).locator('[data-entry][aria-current]')

test('the list of tasks stays next to the task, with its search, and shows what was saved', async ({ page }) => {
  await page.setViewportSize({ width: 1316, height: 823 })
  await seed(page)
  await mockSites(page)
  await page.goto('/hub')
  await card(page, IAG).click()
  await nav(page, 'tasks').click()
  await expect(page.getByTestId('split-hint')).toHaveText('Choose a task')
  await expect(markedTask(page)).toHaveCount(0)
  await page.getByLabel('Inactive too').check()
  await page.getByPlaceholder('Search code or name').fill('m3')
  await page.getByTestId('portal-task-M31').click()
  await expect(markedTask(page)).toContainText('Andromeda')
  await expect(page.getByRole('button', { name: 'Back' })).toHaveCount(1)
  await shot(page, 'tasks-split')

  await page.getByLabel('Priority').fill('7')
  // asked in the list, and by "Back", once each
  for (const leave of [page.getByTestId('portal-task-M33'), page.getByTestId('portal-new-task'), page.getByRole('button', { name: 'Back' })]) {
    await leave.click()
    await page.getByTestId('discard-no').click()
    await expect(page).toHaveURL(/tasks\/M31$/)
    await expect(page.getByLabel('Priority')).toHaveValue('7')
  }
  await page.getByTestId('portal-save').click()
  await page.getByTestId('portal-confirm-yes').click()
  await expect(page.getByTestId('portal-task-M31')).toContainText('priority 7')

  await page.getByTestId('portal-task-M33').click()
  await expect(page).toHaveURL(/tasks\/M33$/)
  await expect(markedTask(page)).toContainText('Triangulum')
  await expect(page.getByLabel('Inactive too')).toBeChecked()
  await expect(page.getByPlaceholder('Search code or name')).toHaveValue('m3')
  await expect(page.getByTestId('portal-task-M31')).toContainText('priority 7')
  await page.getByTestId('portal-task-M31').click()
  await page.getByLabel('Priority').fill('8')
  await page.getByRole('button', { name: 'Back' }).click()
  await page.getByTestId('discard-yes').click()
  await expect(page).toHaveURL(new RegExp(`/site/${IAG}$`))
  await expect(page.getByTestId('discard-changes')).toHaveCount(0)
  await page.evaluate('history.back()')
  await expect(page).toHaveURL(/\/hub$/)
})

test('next to the list a copy is there, and an answer that comes late does not get into another task', async ({ page }) => {
  await page.setViewportSize({ width: 1316, height: 823 })
  await openTaskFromList(page)
  await page.getByTestId('portal-copy').click()
  await page.getByLabel('New code').fill('M31d')
  await page.getByTestId('portal-copy-save').click()
  await expect(page).toHaveURL(/tasks\/M31d\?copied=1/)
  await expect(markedTask(page)).toContainText('M31d')
  await expect(markedTask(page)).toContainText('inactive')

  let release = () => {}
  const late = new Promise<void>((resolve) => (release = resolve))
  await page.route(/\/api\/tasks\/M31\/$/, async (route) => {
    await late
    await route.fallback()
  })
  await page.getByTestId('portal-task-M31').click()
  await page.getByTestId('portal-new-task').click()
  await expect(page.getByTestId('new-form')).toBeVisible()
  const answered = page.waitForResponse(/\/api\/tasks\/M31\/$/)
  release()
  await answered
  await expect(page.getByTestId('new-form')).toBeVisible()
  await expect(page.getByTestId('portal-form')).toHaveCount(0)
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(new RegExp(`/site/${IAG}$`))
})

test('a task opened in portrait: rotated, "Back" asks once and skips the list below it in the history', async ({ page }) => {
  await page.setViewportSize({ width: 823, height: 1316 })
  await openTaskFromList(page)
  await expect(page.getByPlaceholder('Search code or name')).toHaveCount(0)
  await page.getByLabel('Priority').fill('7')
  await page.setViewportSize({ width: 1316, height: 823 })
  await expect(markedTask(page)).toContainText('Andromeda')
  await expect(page.getByLabel('Priority')).toHaveValue('7')
  await page.getByRole('button', { name: 'Back' }).click()
  await page.getByTestId('discard-yes').click()
  await expect(page).toHaveURL(new RegExp(`/site/${IAG}$`))
  await expect(page.getByTestId('discard-changes')).toHaveCount(0)
  await page.evaluate('history.back()')
  await expect(page).toHaveURL(/\/hub$/)
})

test('a task opened from the schedule leads back to it, also next to the list', async ({ page }) => {
  await page.setViewportSize({ width: 1316, height: 823 })
  await openTaskFromList(page)
  await nav(page, 'schedule').click()
  await expect(page).toHaveURL(/schedule$/)
  // The way of "Open task".
  await page.evaluate(`void document.querySelector('#app').__vue_app__.config.globalProperties.$router.push('/portal/${IAG}/tasks/M31?schedule=2026-12-22')`)
  await expect(page.locator('#t-name')).toHaveValue('Andromeda')
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(/schedule$/)
  await page.goto(`/portal/${IAG}/tasks/M31?schedule=2026-12-22`)
  await expect(page.locator('#t-name')).toHaveValue('Andromeda')
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).toHaveURL(/schedule\?night=2026-12-22$/)
})

for (const [width, height] of [[1316, 823], [992, 700]] as const) {
  test(`tasks next to each other fit in ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openTaskFromList(page)
    for (const part of ['split-list', 'split-detail']) {
      expect(await page.getByTestId(part).locator('.screen').evaluate((e) => e.scrollWidth <= e.clientWidth), part).toBe(true)
    }
    await page.getByTestId('portal-new-task').click()
    await expect(page.getByTestId('new-form')).toBeVisible()
    expect(await page.getByTestId('split-detail').locator('.screen').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
    await shot(page, `new-task-${width}`)
  })
}

test.describe('touch targets', () => {
  test.use({ viewport: { width: 823, height: 1316 }, isMobile: true, hasTouch: true })
  test('on a tablet the buttons of the tasks are large enough for a finger', async ({ page }) => {
    await seed(page)
    await mockSites(page)
    await page.goto(`/portal/${IAG}`)
    await expect(page.getByTestId('portal-task-M31')).toBeVisible()
    for (const target of [page.getByTestId('portal-new-task'), page.getByRole('button', { name: 'Refresh' }), page.getByPlaceholder('Search code or name'), nav(page, 'logs')]) {
      expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
  })
})

test('the start screen has one way to add a site, in the corner only on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/login')
  await expect(page.getByRole('button', { name: 'Add a site' })).toHaveCount(2)
  await page.setViewportSize({ width: 1316, height: 823 })
  await expect(page.getByRole('button', { name: 'Add a site' })).toHaveCount(1)
  await page.getByRole('button', { name: 'Add a site' }).click()
  await expect(page.getByText('New site')).toBeVisible()
})

test('a copy without a readable answer is looked up before anything is said', async ({ page }) => {
  await seed(page)
  await mockSites(page)
  await page.goto('/portal/' + IAG + '/tasks/M31')
  await page.getByTestId('portal-copy').click()
  await page.getByLabel('New code').fill('LOST')
  await page.getByTestId('portal-copy-save').click()
  await expect(page.getByTestId('portal-copy-notice')).toContainText('was not created')
})

// 24 December, 01:22 UTC, in the middle of a night. The clock runs on from there.
const SCHEDULE_NOW = new Date('2026-12-24T01:22:00Z')

test('the schedule opens at the present, and a tap leads to the task and back', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await page.clock.install({ time: SCHEDULE_NOW })
  await seed(page)
  await mockSites(page)
  await mockPortalAt(page, SCHEDULE_NOW.getTime())
  await page.goto('/hub')
  await card(page, IAG).click()
  await page.getByTestId('site-nav-schedule').click()
  await expect(page.getByTestId('schedule-night')).toContainText('Tonight, 23 Dec 2026')
  await expect(page.getByTestId('schedule-now')).toBeInViewport()
  const running = page.getByTestId('schedule-obs-1')
  await expect(running).toContainText('Andromeda')
  await expect(running).toContainText('running')
  await expect(page.getByTestId('schedule-obs-20')).toContainText('failed')
  // canceled ones are never asked for
  expect(scheduleStates.length).toBeGreaterThan(0)
  expect(scheduleStates.every((s) => !s.includes('canceled'))).toBe(true)
  // nothing sticks out sideways
  expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true)

  await running.click()
  const panel = page.getByTestId('schedule-panel')
  await expect(panel).toContainText('01:12 to 01:52 UTC, 40 min')
  await expect(panel).toContainText('M31 · Galaxies')
  await expect(running).toBeInViewport()
  await panel.getByRole('button', { name: 'Previous observation' }).click()
  await expect(panel).toContainText('Triangulum')
  await panel.getByRole('button', { name: 'Next observation' }).click()
  await panel.getByTestId('schedule-open-task').click()
  await expect(page.getByTestId('portal-task')).toContainText('galaxies')
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByTestId('schedule-now')).toBeVisible()
})

test('the schedule shows another night, keeps it when coming back, and returns to tonight', async ({ page }) => {
  await page.clock.install({ time: SCHEDULE_NOW })
  await seed(page)
  await mockSites(page)
  await mockPortalAt(page, SCHEDULE_NOW.getTime())
  await page.goto(`/portal/${IAG}/schedule`)
  await expect(page.getByTestId('schedule-obs-1')).toBeVisible()
  await page.getByRole('button', { name: 'Previous night' }).click()
  await expect(page.getByTestId('schedule-night')).toContainText('Night of 22 Dec 2026')
  await expect(page).toHaveURL(/night=2026-12-22/)
  await expect(page.getByTestId('schedule-now')).toHaveCount(0)
  await page.getByTestId('schedule-obs-90').click()
  await page.getByTestId('schedule-open-task').click()
  // the schedule has a Back of its own
  await expect(page).toHaveURL(/tasks\/M33/)
  await expect(page.getByTestId('schedule-night')).toHaveCount(0)
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByTestId('schedule-night')).toContainText('Night of 22 Dec 2026')
  await page.getByRole('button', { name: 'Previous night' }).click()
  await expect(page.getByTestId('schedule-empty')).toBeVisible()
  await page.getByTestId('schedule-tonight').click()
  await expect(page.getByTestId('schedule-obs-1')).toBeVisible()
  await expect(page).toHaveURL(/schedule$/)
})

async function openSchedule(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height })
  await page.clock.install({ time: SCHEDULE_NOW })
  await seed(page)
  await mockSites(page)
  await mockPortalAt(page, SCHEDULE_NOW.getTime())
  await page.goto(`/portal/${IAG}/schedule`)
  await expect(page.getByTestId('schedule-obs-1')).toBeVisible()
}
const boxOf = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!

for (const [name, width, height] of [['tablet', 1316, 823], ['smallest', 992, 600]] as const) {
  test(`the observation is next to the schedule, which does not move (${name})`, async ({ page }) => {
    await openSchedule(page, width, height)
    await expect(page.getByTestId('schedule-hint')).toHaveText('Choose an observation')
    const before = [await boxOf(page, 'schedule-timeline'), await boxOf(page, 'schedule-obs-1')]
    await page.getByTestId('schedule-obs-1').click()
    const panel = page.getByTestId('schedule-panel')
    await expect(panel).toContainText('01:12 to 01:52 UTC, 40 min')
    await expect(page.getByTestId('schedule-hint')).toHaveCount(0)
    expect([await boxOf(page, 'schedule-timeline'), await boxOf(page, 'schedule-obs-1')]).toEqual(before)
    const side = await boxOf(page, 'schedule-panel')
    expect(side.x).toBeGreaterThanOrEqual(before[0]!.x + before[0]!.width)
    expect(side.x + side.width).toBeLessThanOrEqual(width)
    expect(await fits(page)).toBe(true)
    await shot(page, `schedule-side-${name}`)
    // going through the night keeps the buttons in place
    const next = panel.getByRole('button', { name: 'Next observation' })
    const at = await next.boundingBox()
    await next.click()
    await expect(panel).toContainText('FOCUS')
    expect(await next.boundingBox()).toEqual(at)
    await panel.getByRole('button', { name: 'Close' }).click()
    await expect(page.getByTestId('schedule-hint')).toBeVisible()
  })
}

test('below the schedule the observation leaves most of the height as before', async ({ page }) => {
  await openSchedule(page, 360, 400)
  await page.getByTestId('schedule-obs-1').click()
  await expect(page.getByTestId('schedule-panel')).toBeVisible()
  await expect(page.getByTestId('schedule-hint')).toHaveCount(0)
  const [line, panel] = [await boxOf(page, 'schedule-timeline'), await boxOf(page, 'schedule-panel')]
  expect(panel.y).toBeGreaterThanOrEqual(line.y + line.height - 1)
  // without the bar at the bottom and 8 px at the top
  expect(panel.height).toBeLessThanOrEqual(0.6 * (400 - 57 - 8) + 1)
})

test('rotating keeps the observation and the place in the schedule', async ({ page }) => {
  await openSchedule(page, 823, 1316)
  const last = page.getByTestId('schedule-obs-40')
  await last.click()
  const panel = page.getByTestId('schedule-panel')
  await expect(panel).toContainText('Triangulum')
  for (const [width, height] of [[1316, 823], [823, 1316], [1316, 823]] as const) {
    await page.setViewportSize({ width, height })
    await expect(page.locator('.screen.split')).toHaveCount(width > 992 ? 1 : 0)
    await expect(panel).toContainText('Triangulum')
    await expect(last).toBeInViewport({ ratio: 0.9 })
  }
  // Not selected: what is at the top stays there.
  await panel.getByRole('button', { name: 'Close' }).click()
  const line = page.getByTestId('schedule-timeline')
  await line.evaluate((el) => (el.scrollTop = 150))
  await page.setViewportSize({ width: 823, height: 1316 })
  await expect(page.locator('.screen.split')).toHaveCount(0)
  const top = await line.evaluate((el) => [el.scrollTop, el.scrollHeight - el.clientHeight])
  expect(top[0]).toBe(Math.min(150, top[1]!))
})

test('rotating does not bring back an observation that was scrolled away', async ({ page }) => {
  await openSchedule(page, 1316, 823)
  await page.getByTestId('schedule-obs-40').click()
  const line = page.getByTestId('schedule-timeline')
  await line.evaluate((el) => (el.scrollTop = 0))
  await expect(page.getByTestId('schedule-obs-40')).not.toBeInViewport()
  await page.setViewportSize({ width: 1316, height: 700 })
  await page.clock.runFor(100)
  expect(await line.evaluate((el) => el.scrollTop)).toBe(0)
})

test('a refresh of the schedule does not move what is being read', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 })
  await page.clock.install({ time: SCHEDULE_NOW })
  await seed(page)
  await mockSites(page)
  await mockPortalAt(page, SCHEDULE_NOW.getTime())
  await page.goto(`/portal/${IAG}/schedule`)
  const last = page.getByTestId('schedule-obs-40')
  await expect(last).toBeAttached()
  await last.scrollIntoViewIfNeeded()
  await page.getByTestId('schedule-timeline').evaluate((el) => (el.scrollTop += 200))
  await expect(page.getByTestId('schedule-to-now')).toBeVisible()
  const before = (await last.boundingBox())!.y
  // more focus runs above: the scale stretches there
  extraRows.push([-20, 2], [-17, 2], [-14, 2])
  const asked = scheduleStates.length
  await page.clock.runFor(31_000)
  await expect.poll(() => scheduleStates.length).toBeGreaterThan(asked)
  await expect(page.getByTestId('schedule-obs-202')).toBeAttached()
  expect(Math.abs((await last.boundingBox())!.y - before)).toBeLessThan(2)
  await page.getByTestId('schedule-to-now').click()
  await expect(page.getByTestId('schedule-now')).toBeInViewport()
})

test('after sunrise the schedule names what still runs from last night', async ({ page }) => {
  const morning = new Date('2026-12-24T09:00:00Z')
  await page.clock.install({ time: morning })
  await seed(page)
  await mockSites(page)
  await mockPortalAt(page, morning.getTime())
  await page.goto(`/portal/${IAG}/schedule`)
  await expect(page.getByTestId('schedule-night')).toContainText('Tonight, 24 Dec 2026')
  await expect(page.getByTestId('schedule-rest')).toHaveText('Still running from last night: Andromeda')
  await page.getByTestId('schedule-rest').click()
  await expect(page.getByTestId('schedule-night')).toContainText('Night of 23 Dec 2026')
  await expect(page.getByTestId('schedule-now')).toBeInViewport()
})

test('the schedule of a portal that says 401 shows no access', async ({ page }) => {
  await seed(page)
  await mockSites(page, { portalStatus: 401 })
  await page.goto(`/portal/${IAG}/schedule`)
  await expect(page.getByTestId('schedule-error')).toHaveText('Your account has no access to the portal at IAG50.')
})

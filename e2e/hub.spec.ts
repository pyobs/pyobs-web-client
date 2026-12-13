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

// The bodies of the PATCH requests the portal mock received.
const patches: Record<string, unknown>[] = []
const posts: Record<string, unknown>[] = []
const created = new Set<string>()

async function mockPortal(page: Page, status = 200) {
  patches.length = 0
  posts.length = 0
  created.clear()
  const now = Date.now()
  const obs = (id: number, task: string, state: string, start: number, end: number) => ({ id, task, state, start: new Date(start).toISOString(), end: new Date(end).toISOString() })
  await page.route(`${IAG_PORTAL}**`, (route: Route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (status !== 200) return route.fulfill({ status, headers: CORS, json: { detail: 'no' } })
    const url = new URL(request.url())
    if (url.pathname.endsWith('/observations/')) {
      const state = url.searchParams.get('state')
      // An old observation the portal never closed comes first, as it orders by start: the hub must skip it.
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

test('changing the login server on the hub says nothing about missing admin screens', async ({ page }) => {
  await seed(page)
  await mockSites(page)
  // IAG50's web-admin refuses the token, which ends the login while the hub is shown.
  await page.route(`${IAG_ADMIN}app/me/`, (route) =>
    route.request().method() === 'OPTIONS' ? route.fallback() : route.fulfill({ status: 401, headers: CORS, json: {} }),
  )
  await page.goto('/hub')
  await expect(page.getByText('Your login has ended')).toBeVisible({ timeout: 15000 })

  // Without a login server no site may get a token, so the hub has no cards left.
  await page.getByTestId('login-server-change').click()
  await expect(card(page, IAG)).toHaveCount(0)
  await expect(page.getByText('Your login has ended')).toBeVisible()
  await expect(page.getByText('None of your sites has admin screens')).toHaveCount(0)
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

test('a tap on a card opens the admin list of that site', async ({ page }) => {
  await seed(page)
  await mockSites(page)
  await page.goto('/hub')
  await card(page, IAG).getByText('1 running').click({ timeout: 15000 })
  await expect(page).toHaveURL(new RegExp(`/admin/${IAG}$`))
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

test('a signed-in browser without a site that has REST services starts on the login, not an empty hub', async ({ page }) => {
  await seed(page)
  await mockSites(page)
  await page.route(`https://${IAG}/.well-known/pyobs.json`, (route) => route.fulfill({ headers: CORS, json: { version: 1, name: 'IAG50', services: [] } }))
  await page.route(`https://${MONET}/.well-known/pyobs.json`, (route) => route.fulfill({ headers: CORS, json: { version: 1, name: 'MONET', services: [] } }))
  await page.goto('/')
  // The migrated label is on the site and on its login.
  await expect(page.getByText('IAG50', { exact: true }).first()).toBeVisible()
  await expect(page).not.toHaveURL(/\/hub/)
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
  await card(page, IAG).getByTestId('hub-tasks').click()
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
  await expect(page.getByLabel('Active')).not.toBeChecked()
  expect(posts.at(-1)).toMatchObject({ id: 'M31b', name: 'Andromeda copy', project: 'galaxies', active: false })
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

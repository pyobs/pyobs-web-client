import { test, expect, type Page } from '@playwright/test'
import { CORS, KEYCLOAK, mockKeycloak } from './keycloakMock'
import { mockXmpp, online, type XmppMock } from './xmppMock'
import { connect, disconnect, entry, hint, indicator, panel } from './connectionPanel'

// The Modules page of a site: connecting and disconnecting, against a WebSocket that plays the part of an XMPP server that
// far (login and resource binding). Needs no XMPP server.

// Below a domain that may get the login token.
const NORTH = 'north.monet.uni-goettingen.de'
const SOUTH = 'south.monet.uni-goettingen.de'
const NEW = 'new.monet.uni-goettingen.de'

async function start(page: Page) {
  online.clear()
  const xmpp: Record<string, XmppMock> = {}
  await mockKeycloak(page)
  for (const [domain, name] of [[NORTH, 'North'], [SOUTH, 'South'], [NEW, 'New']] as const) {
    await page.route(`https://${domain}/.well-known/pyobs.json`, (route) =>
      route.fulfill({
        headers: CORS,
        json: {
          version: 1, name, keycloak: KEYCLOAK, xmpp: { domain, websocket: `wss://${domain}/ws` },
          services: [{ type: 'admin', url: `https://admin.${domain}/`, api: `https://admin.${domain}/api/` }],
        },
      }),
    )
    await page.route(`https://admin.${domain}/**`, (route) => route.fulfill({ status: 404, headers: CORS, json: {} }))
    xmpp[domain] = await mockXmpp(page, domain, { dome: ['IRoof'], camera: ['ICamera'], helper: [] })
  }
  await page.addInitScript(
    ([north, south, fresh]) => {
      localStorage.setItem('pyobs_keycloak_used', '1')
      localStorage.setItem('pyobs_app_features', '1')
      if (localStorage.getItem('pyobs_site_list')) return
      localStorage.setItem('pyobs_site_list', JSON.stringify([{ domain: north }, { domain: south }, { domain: fresh }]))
      localStorage.setItem('pyobs_xmpp_logins', JSON.stringify([{ jid: `tim@${north}`, label: 'Observer' }, { jid: `tim@${south}` }]))
    },
    [NORTH, SOUTH, NEW],
  )
  await page.setViewportSize({ width: 384, height: 780 })
  return xmpp
}


async function login(page: Page, password: string) {
  await page.getByPlaceholder('••••••••').fill(password)
  await page.getByRole('button', { name: /Connect$/ }).click()
}

const list = (page: Page) => page.getByTestId('modules-list')
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
}
const back = (page: Page) => page.getByRole('button', { name: 'Back', exact: true }).click()
const nav = (page: Page, tab: string) => page.getByTestId(`site-nav-${tab}`)
const onModules = (page: Page, domain: string) => expect(page).toHaveURL(new RegExp(`/xmpp/${domain}$`))

test('connect, look at the site while connected, disconnect', async ({ page }) => {
  await start(page)
  await page.goto('/hub')
  await page.getByTestId(`hub-card-${NORTH}`).click()
  await page.getByTestId('site-nav-xmpp').click()
  await onModules(page, NORTH)
  await expect(hint(page)).toHaveText('Not connected. Tap here to connect')
  await expect(page.getByTestId('site-nav-connected')).toHaveCount(0)
  await shot(page, 'modules-off')

  await connect(page)
  await login(page, 'right')
  // The modules are on the same page, with the bar.
  await onModules(page, NORTH)
  await expect(list(page)).toContainText('camera')
  await expect(list(page)).toContainText('dome')
  await expect(page.getByTestId('site-nav-connected')).toBeVisible()
  await expect(page.getByText('Dashboard')).toHaveCount(0)
  expect([...online]).toEqual([`tim@${NORTH}`])
  await shot(page, 'modules-on')

  // To the overview and back, still connected.
  await back(page)
  await expect(page).toHaveURL(new RegExp(`/site/${NORTH}$`))
  await page.getByTestId('site-nav-xmpp').click()
  await expect(list(page)).toContainText('dome')

  await disconnect(page)
  await expect(hint(page)).toBeVisible()
  await expect.poll(() => online.size).toBe(0)
  await page.waitForTimeout(300)
  await expect(page.getByRole('alert')).toHaveCount(0)
  // The login left no step behind: the overview, then the hub.
  await back(page)
  await expect(page).toHaveURL(new RegExp(`/site/${NORTH}$`))
  await back(page)
  await expect(page).toHaveURL(/\/hub$/)
})

async function connected(page: Page) {
  const xmpp = await start(page)
  await page.goto(`/login?connect=tim@${NORTH}`)
  await login(page, 'right')
  await onModules(page, NORTH)
  await expect(list(page)).toContainText('dome')
  return xmpp[NORTH]!
}

test('a module: "Back" leads to the modules, no second bar', async ({ page }) => {
  await connected(page)
  await list(page).getByText('dome').click()
  await expect(page).toHaveURL(new RegExp(`/xmpp/${NORTH}/account/dome$`))
  const choice = page.getByLabel('Module', { exact: true })
  await expect(choice.locator('option:checked')).toHaveText('dome')
  await expect(choice.locator('option')).toHaveText(['camera', 'dome', 'helper'])
  await expect(page.getByTestId('site-nav')).toHaveCount(0)
  await expect(page.getByText('Dashboard')).toHaveCount(0)
  await shot(page, 'module')
  await choice.selectOption('camera')
  await expect(page).toHaveURL(new RegExp(`/xmpp/${NORTH}/account/camera$`))
  await back(page)
  await onModules(page, NORTH)

})

test('events and shell: there without a connection, and only for the site of the page', async ({ page }) => {
  const xmpp = await start(page)
  const modules = page.getByTestId('shell-modules')
  await page.goto(`/site/${NORTH}`)
  for (const [tab, name] of [['events', 'Events'], ['shell', 'Shell']] as const) {
    await nav(page, tab).click()
    await expect(page).toHaveURL(new RegExp(`/${tab}/${NORTH}$`))
    await expect(page.getByRole('heading', { name, exact: true })).toHaveCount(1)
    await expect(hint(page)).toHaveText('Not connected. Tap here to connect')
    await shot(page, `${tab}-off`)
  }
  await expect(modules).toHaveCount(0)

  // The login leads back here.
  await connect(page)
  await login(page, 'right')
  await expect(page).toHaveURL(new RegExp(`/shell/${NORTH}$`))
  await expect(modules).toContainText('dome')
  await expect(hint(page)).toHaveCount(0)
  // Fills the page above the bar and scrolls inside.
  expect(await page.locator('.screen').evaluate((e) => e.scrollHeight <= e.clientHeight && e.scrollWidth <= e.clientWidth)).toBe(true)
  await shot(page, 'shell-on')
  await nav(page, 'events').click()
  await page.getByRole('button', { name: 'Send event' }).click()
  await expect(page.getByText('No modules online declare any events.')).toBeVisible()
  await shot(page, 'events-on')

  // A command to the other site's modules from here would go to the wrong telescope.
  await page.goto(`/shell/${SOUTH}`)
  await expect(indicator(page)).toHaveAttribute('aria-label', 'XMPP: Connected, North')
  await expect(hint(page)).toHaveText('Connected to North. Tap here to disconnect first')
  await expect(modules).toHaveCount(0)

  // Lost for good: the page stays and says so.
  await page.goto(`/shell/${NORTH}`)
  await expect(modules).toContainText('dome')
  xmpp[NORTH]!.refuse()
  xmpp[NORTH]!.drop()
  await expect(hint(page).getByRole('alert')).toBeVisible({ timeout: 15000 })
  await expect(page).toHaveURL(new RegExp(`/shell/${NORTH}$`))
  await back(page)
  await expect(page).toHaveURL(new RegExp(`/site/${NORTH}$`))
})

test('a site without a login has no events and shell', async ({ page }) => {
  await start(page)
  await page.goto(`/site/${NEW}`)
  await expect(nav(page, 'overview')).toBeVisible()
  await expect(nav(page, 'events')).toHaveCount(0)
  await expect(nav(page, 'shell')).toHaveCount(0)
})

test('the login can be edited while connected, and removing it ends the connection', async ({ page }) => {
  await connected(page)
  await indicator(page).click()
  await entry(page, 'Login settings').click()
  await expect(page.getByRole('heading', { name: 'Login settings' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save and connect' })).toHaveCount(0)
  await page.getByRole('button', { name: /Add$/ }).click()
  await page.getByPlaceholder('pyobs', { exact: true }).fill('cache')
  await page.getByPlaceholder('https://archive.example.com/pyobs/').fill('https://files.example/')
  await page.getByRole('button', { name: 'Save', exact: true }).first().click()
  await expect(page.getByText('https://files.example/')).toBeVisible()
  await shot(page, 'edit-login')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await onModules(page, NORTH)
  await expect(list(page)).toContainText('dome')
  expect(await page.evaluate(() => localStorage.getItem('pyobs_vfs_config'))).toContain(`"tim@${NORTH}":[{"root":"cache"`)

  await indicator(page).click()
  await entry(page, 'Login settings').click()
  await page.getByRole('button', { name: 'Remove XMPP login' }).click()
  await page.getByRole('button', { name: 'Confirm remove?' }).click()
  await onModules(page, NORTH)
  await expect.poll(() => online.size).toBe(0)
})

test('the old addresses lead to the pages of the site, also after a reload', async ({ page }) => {
  await connected(page)
  for (const old of ['/', '/more']) {
    await page.goto(old)
    await onModules(page, NORTH)
    await expect(list(page)).toContainText('dome')
  }
  await page.goto('/logging')
  await expect(page).toHaveURL(new RegExp(`/logs/${NORTH}$`))
  for (const tab of ['events', 'shell']) {
    await page.goto(`/${tab}`)
    await expect(page).toHaveURL(new RegExp(`/${tab}/${NORTH}$`))
    await expect(nav(page, tab)).toHaveAttribute('aria-current', 'page')
  }
  await page.goto('/settings')
  await onModules(page, NORTH)
})

test('a lost connection comes back, and if it does not, the Modules page says so', async ({ page }) => {
  const xmpp = await connected(page)
  xmpp.drop()
  await expect(list(page)).toContainText('dome', { timeout: 15000 })
  await expect(page.getByTestId('site-nav')).toBeVisible()

  await list(page).getByText('dome').click()
  await expect(page).toHaveURL(/\/account\/dome$/)
  xmpp.refuse()
  xmpp.drop()
  // The page stays, says that a command may have been lost, and connects again.
  await expect(page.getByRole('alert')).toContainText('Connection failed', { timeout: 15000 })
  await expect(page.getByText('The connection was lost. A command sent just before')).toBeVisible()
  await expect(page).toHaveURL(/\/account\/dome$/)
  await expect(hint(page)).toBeVisible()
})

test('a site file that comes after connecting brings the pages of the site', async ({ page }) => {
  await start(page)
  let release = () => {}
  const late = new Promise<void>((resolve) => (release = resolve))
  await page.route(`https://${NEW}/.well-known/pyobs.json`, async (route) => {
    await late
    await route.fallback()
  })
  await page.goto('/hub')
  await expect(page.getByText('Signed in as')).toBeVisible()
  await page.evaluate((jid) => localStorage.setItem('pyobs_xmpp_logins', JSON.stringify([{ jid }])), `tim@${NEW}`)
  await page.goto(`/login?connect=tim@${NEW}`)
  setTimeout(release, 3000)
  await login(page, 'right')
  await onModules(page, NEW)
  await expect(list(page)).toContainText('dome')
})

test('an exposure uses the settings of the camera, gain and offset are only sent if edited', async ({ page }) => {
  await start(page)
  const iface = (name: string, commands: string) => `<interface xmlns="urn:pyobs:interface:${name}:1" name="${name}">${commands}<state node="state/${name}/1"/></interface>`
  const command = (name: string, params: Record<string, string>) =>
    `<command name="${name}">${Object.entries(params).map(([p, type]) => `<parameter name="${p}" type="${type}"/>`).join('')}</command>`
  const int = (name: string, value: number) => `<${name}><int>${value}</int></${name}>`
  const list = (tag: string, values: string[]) => `<${tag}><items>${values.map((v) => `<item>${v}</item>`).join('')}</items></${tag}>`
  const doubles = (values: number[]) => values.map((v) => `<double>${v}</double>`)
  const device = (label: string, values: number[]) => `<state><label><string>${label}</string></label>${list('values', doubles(values))}</state>`
  const xmpp = await mockXmpp(page, NORTH, {
    kl4040: [
      '<interface xmlns="urn:pyobs:interface:ICamera:1" name="ICamera"><command name="grab_data"><parameter name="broadcast" type="bool"/></command></interface>',
      iface('IWindow', command('set_window', { left: 'int32', top: 'int32', width: 'int32', height: 'int32' })),
      iface('IBinning', command('set_binning', { x: 'int32', y: 'int32' })),
      iface('IExposureTime', command('set_exposure_time', { exposure_time: 'float64' })),
      iface('IGain', command('set_gain', { gain: 'float64', device: 'int32' }) + command('set_offset', { offset: 'float64', device: 'int32' })),
      `<capabilities xmlns="urn:pyobs:capabilities:IWindow:1">${int('full_frame_x', 0)}${int('full_frame_y', 0)}${int('full_frame_width', 4096)}${int('full_frame_height', 4096)}</capabilities>`,
      `<capabilities xmlns="urn:pyobs:capabilities:IBinning:1">${list('binnings', [1, 2].map((b) => `<state>${int('x', b)}${int('y', b)}</state>`))}</capabilities>`,
      `<capabilities xmlns="urn:pyobs:capabilities:IGain:1">${list('devices', [device('high', [2.8, 16.5]), device('low', [0.4, 1.2])])}</capabilities>`,
    ],
  })
  const gain = (gains: number[], offsets: number[]) =>
    `<gain>${doubles(gains)[0]}</gain><offset>${doubles(offsets)[0]}</offset>${list('gains', doubles(gains))}${list('offsets', doubles(offsets))}`
  Object.assign(xmpp.states, {
    'kl4040:IWindow': int('x', 0) + int('y', 0) + int('width', 4096) + int('height', 4096),
    'kl4040:IBinning': int('x', 2) + int('y', 2),
    'kl4040:IExposureTime': '<exposure_time><double>1.5</double></exposure_time>',
    'kl4040:IGain': gain([16.5, 0.4], [15800, 15605]),
  })
  let sent: string[] = []
  xmpp.rpc = (_, method, text) => {
    if (!method.startsWith('set_') && method !== 'grab_data') return ''
    sent.push([method, ...[...text.matchAll(/<(?:int|double)>([^<]*)</g)].map((m) => m[1])].join(' '))
    return method === 'grab_data' ? '<string>/nowhere/image.fits</string>' : ''
  }

  await page.goto(`/login?connect=tim@${NORTH}`)
  await login(page, 'right')
  await page.getByText('kl4040', { exact: true }).first().click()
  await expect(page.getByTestId('camera-settings-binning')).toHaveValue('2x2')
  await expect(page.getByTestId('camera-gain-0')).toHaveValue('16.5')
  await expect(page.getByTestId('camera-offset-1')).toHaveValue('15605')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/camera-settings.png`, fullPage: true })
  const expose = page.getByRole('button', { name: /Expose/ })
  await expose.click()
  const settings = ['set_binning 2 2', 'set_window 0 0 4096 4096', 'set_exposure_time 1.5']
  await expect.poll(() => sent).toEqual([...settings, 'grab_data'])

  // An edit stays when the camera publishes something else, and is sent once.
  sent = []
  await page.getByTestId('camera-gain-1').selectOption('1.2')
  await page.getByTestId('camera-offset-1').fill('15700')
  xmpp.publish('kl4040:IGain', gain([2.8, 0.4], [15800, 15605]))
  await expect(page.getByTestId('camera-gain-0')).toHaveValue('2.8')
  await expect(page.getByTestId('camera-gain-1')).toHaveValue('1.2')
  await expose.click()
  await expect.poll(() => sent).toEqual([...settings, 'set_gain 1.2 1', 'set_offset 15700 1', 'grab_data'])
  await expect(expose).toBeEnabled()
  sent = []
  await expose.click()
  await expect.poll(() => sent).toEqual([...settings, 'grab_data'])
})

test('an image is loaded with the VFS endpoint of the site file and the login', async ({ page }) => {
  const xmpp = await start(page)
  const files = `https://${NORTH}/pyobs/filecache/`
  await page.route(`https://${NORTH}/.well-known/pyobs.json`, (route) =>
    route.fulfill({
      headers: CORS,
      json: { version: 1, name: 'North', keycloak: KEYCLOAK, xmpp: { domain: NORTH, websocket: `wss://${NORTH}/ws` }, services: [{ type: 'vfs', root: 'cache', url: files, login: true }] },
    }),
  )
  xmpp[NORTH] = await mockXmpp(page, NORTH, {
    camera: ['<interface xmlns="urn:pyobs:interface:ICamera:1" name="ICamera"/>', '<interface xmlns="urn:pyobs:interface:IData:1" name="IData"/>'].map((i) =>
      i.replace('/>', '><command name="grab_data"><parameter name="broadcast" type="bool"/></command></interface>'),
    ),
  })
  xmpp[NORTH].rpc = (_, method) => (method === 'grab_data' ? '<string>/cache/image.fits</string>' : '')
  // 4 x 4 pixels
  const cards = ['SIMPLE  =                    T', 'BITPIX  =                    8', 'NAXIS   =                    2', 'NAXIS1  =                    4', 'NAXIS2  =                    4', 'END']
  const fits = Buffer.concat([Buffer.from(cards.map((c) => c.padEnd(80)).join('').padEnd(2880)), Buffer.alloc(2880, Buffer.from([0, 50, 100, 200]))])
  const asked: (string | undefined)[] = []
  let answer = 200
  await page.route(`${files}**`, (route) => {
    asked.push(`${route.request().url()} ${route.request().headers().authorization}`)
    return answer === 200 ? route.fulfill({ headers: CORS, body: fits }) : route.fulfill({ status: answer, headers: CORS, body: '' })
  })

  await page.goto(`/login?connect=tim@${NORTH}`)
  await login(page, 'right')
  await expect(indicator(page)).toHaveAttribute('aria-label', /Connected/)
  await indicator(page).click()
  await entry(page, 'Login settings').click()
  await expect(page.getByTestId('site-vfs-endpoint')).toContainText('From the site, with your pyobs login')
  await expect(page.getByText('Files of the modules (cache)')).toBeVisible()
  await page.getByTestId('site-vfs-endpoint').scrollIntoViewIfNeeded()
  await shot(page, 'vfs-settings')
  await back(page)
  await page.getByText('camera', { exact: true }).first().click()
  const expose = page.getByRole('button', { name: /Expose/ })
  await expose.click()
  await expect.poll(() => asked).toEqual([`${files}image.fits Bearer access-1`])
  await expect(page.locator('canvas').first()).toBeVisible()
  await shot(page, 'vfs-image')

  answer = 401
  await expose.click()
  await expect(page.getByText('Your pyobs account may not load files from this site.')).toBeVisible()
})

test('the page "Sites": add a site without services, connect, edit and remove it', async ({ page }) => {
  const PLAIN = 'plain.example'
  await start(page)
  await page.route(`https://${PLAIN}/.well-known/pyobs.json`, (route) => route.fulfill({ headers: CORS, json: { version: 1, name: 'Plain', xmpp: { domain: PLAIN, websocket: `wss://${PLAIN}/ws` }, services: [] } }))
  await mockXmpp(page, PLAIN, { dome: ['IRoof'] })
  await page.goto('/hub')
  await expect(page.getByTestId(`hub-card-${NORTH}`)).toBeVisible()
  await page.getByRole('button', { name: 'Add a site' }).click()
  await page.getByLabel('Domain or XMPP JID').fill(PLAIN)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const plain = page.getByTestId(`plain-card-${PLAIN}`)
  await expect(plain).toContainText('Tap to add one')
  await shot(page, 'sites')

  // Without a login, a tap leads to where one can be added.
  await plain.click()
  await expect(page).toHaveURL(new RegExp(`/edit-site/${PLAIN}$`))
  await page.getByRole('button', { name: 'Add XMPP login' }).click()
  await page.getByLabel('Username, or full JID').fill('tim')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByTestId('site-logins')).toContainText(`tim@${PLAIN}`)
  await shot(page, 'edit-site')
  await back(page)
  await expect(page).toHaveURL(/\/hub$/)

  // Its modules are in the old layout, from where the way back is under More.
  await expect(plain).toContainText('Tap to connect')
  await plain.click()
  await login(page, 'right')
  await expect(page.getByText('Dashboard').first()).toBeVisible()
  await expect(page.getByText('dome')).toBeVisible()
  await page.getByText('More', { exact: true }).click()
  await page.getByText('Sites', { exact: true }).click()
  await expect(plain).toContainText('Connected. Tap to open')
  await plain.click()
  await expect(page.getByText('dome')).toBeVisible()
  await page.goto('/hub')

  await disconnect(page)
  await expect(plain).toContainText('Tap to connect')

  // The settings of a login, and back to those of its site.
  await page.getByTestId(`edit-${PLAIN}`).click()
  await page.getByTestId('site-logins').getByText(`tim@${PLAIN}`).click()
  await expect(page.getByRole('heading', { name: 'Login settings' })).toBeVisible()
  await back(page)
  await expect(page).toHaveURL(new RegExp(`/edit-site/${PLAIN}$`))
  await page.getByTestId('remove-site').click()
  await page.getByTestId('remove-site').click()
  await expect(page).toHaveURL(/\/hub$/)
  await expect(plain).toHaveCount(0)
  await expect(page.getByTestId(`hub-card-${NORTH}`)).toBeVisible()
})

test('on the page "Sites" connecting moves nothing, and removing the connected site disconnects', async ({ page }) => {
  await start(page)
  await page.addInitScript((jid) => localStorage.setItem(`capacitor-storage_pw:${jid}`, JSON.stringify('right')), `tim@${SOUTH}`)
  await page.goto('/hub')
  await expect(page.getByText('Signed in as')).toBeVisible()
  const cards = page.locator('[data-testid^="hub-card-"]')
  await expect(cards).toHaveCount(3)
  const order = () => cards.getByRole('heading').allTextContents()
  const before = await order()
  await indicator(page).click()
  await entry(page, 'Connect to South').click()
  await expect(indicator(page)).toHaveAttribute('aria-label', 'XMPP: Connected, South')
  expect(await order()).toEqual(before)

  await page.getByTestId(`edit-${SOUTH}`).click()
  await page.getByTestId('remove-site').click()
  await page.getByTestId('remove-site').click()
  await expect(page).toHaveURL(/\/hub$/)
  await expect(page.getByTestId(`hub-card-${SOUTH}`)).toHaveCount(0)
  await expect.poll(() => online.size).toBe(0)
})

test('on a tablet the same pages', async ({ page }) => {
  await connected(page)
  await page.setViewportSize({ width: 1180, height: 820 })
  await expect(list(page)).toContainText('dome')
  await expect(page.locator('#sidebar')).toHaveCount(0)
  await shot(page, 'modules-tablet')
  await list(page).getByText('dome').click()
  await expect(page.getByTestId('module-title')).toHaveText('dome')
  await expect(list(page)).toBeVisible()
  await expect(page.locator('#sidebar')).toHaveCount(0)
  await expect(page.getByTestId('site-nav-xmpp')).toHaveAttribute('aria-current', 'page')
  await shot(page, 'module-tablet')
  await nav(page, 'shell').click()
  await expect(page).toHaveURL(new RegExp(`/shell/${NORTH}$`))
  await expect(nav(page, 'shell')).toHaveAttribute('aria-current', 'page')
  expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true)
  await shot(page, 'shell-tablet')
  await page.getByTestId('site-nav-xmpp').click()
  await expect(list(page)).toContainText('dome')
})

test('the web version, and the app without a pyobs account, keep the old navigation', async ({ page }) => {
  await start(page)
  for (const key of ['pyobs_app_features', 'pyobs_keycloak_used']) {
    await page.addInitScript(
      (off) => {
        localStorage.setItem('pyobs_app_features', '1')
        localStorage.setItem('pyobs_keycloak_used', '1')
        localStorage.removeItem(off)
        // No silent login, which would set it again.
        sessionStorage.setItem('pyobs_keycloak_silent_tried', '1')
      },
      key,
    )
    await page.goto('/')
    if (key === 'pyobs_app_features') {
      await page.getByText(`tim@${NORTH}`).click()
      await login(page, 'right')
    }
    await expect(page.getByText('Dashboard').first()).toBeVisible()
    await expect(page.getByText('dome')).toBeVisible()
    await page.getByText('More', { exact: true }).click()
    await expect(page).toHaveURL(/\/more$/)
    // Vue's developer tools lie over the middle of the bar.
    await page.getByText('Logs', { exact: true }).dispatchEvent('click')
    await expect(page.getByRole('heading', { name: 'Logging' })).toBeVisible()
  }
})

test('connected to another site: disconnect first, then connect', async ({ page }) => {
  await connected(page)
  await page.goto('/hub')
  await page.getByTestId(`hub-card-${SOUTH}`).click()
  await expect(page.getByTestId('site-nav-connected')).toHaveCount(0)
  await page.getByTestId('site-nav-xmpp').click()
  await expect(hint(page)).toHaveText('Connected to North. Tap here to disconnect first')
  await shot(page, 'modules-other')
  await hint(page).getByRole('button').click()
  await shot(page, 'panel-other')
  await expect(panel(page).getByRole('button')).toHaveText([/Open modules/, /Login settings/, /^Disconnect$/])
  await entry(page, 'Disconnect').click()
  await expect.poll(() => online.size).toBe(0)
  await expect(page).toHaveURL(new RegExp(`/xmpp/${SOUTH}$`))
  await connect(page)
  await login(page, 'right')
  await onModules(page, SOUTH)
  await expect(list(page)).toContainText('dome')
  await page.waitForTimeout(1500)
  expect([...online]).toEqual([`tim@${SOUTH}`])
})

test('a saved password connects once', async ({ page }) => {
  const xmpp = await start(page)
  await page.addInitScript((jid) => localStorage.setItem(`capacitor-storage_pw:${jid}`, JSON.stringify('right')), `tim@${NORTH}`)
  await page.goto(`/xmpp/${NORTH}`)
  await connect(page)
  await expect(list(page)).toContainText('dome')
  // Longer than a second login would take.
  await page.waitForTimeout(1500)
  await expect(list(page)).toContainText('dome')
  await onModules(page, NORTH)
  expect(xmpp[NORTH]!.opened()).toBe(1)

  await disconnect(page)
  await expect.poll(() => xmpp[NORTH]!.open()).toBe(0)
})

test('a wrong password asks again', async ({ page }) => {
  await start(page)
  await page.goto(`/xmpp/${NORTH}`)
  await connect(page)
  await login(page, 'wrong')
  await expect(page.getByText('Authentication failed')).toBeVisible()
  await login(page, 'right')
  await onModules(page, NORTH)
  await expect(list(page)).toContainText('dome')
})

test('a site without a saved login leads to the form, where the username is enough', async ({ page }) => {
  await start(page)
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto(`/xmpp/${NEW}`)
  await hint(page).getByRole('button').click()
  await entry(page, 'Add login').click()
  const field = page.getByLabel('Username, or full JID')
  const domain = page.getByTestId('login-domain')
  await expect(domain).toHaveText(`@${NEW}`)
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
  // a login on another domain
  await field.fill('tim@other.example')
  await expect(domain).toHaveCount(0)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText('tim@other.example', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Change' }).click()
  await expect(field).toHaveValue('tim@other.example')

  await field.fill(' tim ')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/username.png` })
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText(`tim@${NEW}`, { exact: true })).toBeVisible()
  // what a password manager saves
  await expect(page.locator('#xmppLogin')).toHaveValue(`tim@${NEW}`)
  await page.getByRole('button', { name: 'Change' }).click()
  await expect(field).toHaveValue('tim')
  await field.press('Enter')
  await login(page, 'right')
  await onModules(page, NEW)
  await expect(list(page)).toContainText('dome')
  expect([...online]).toEqual([`tim@${NEW}`])
})

test('the header shows the connection on every page, and names another site', async ({ page }) => {
  await connected(page)
  await expect(indicator(page)).toHaveAttribute('aria-label', 'XMPP: Connected, North')
  const other = page.getByTestId('connected-elsewhere')
  await expect(other).toHaveCount(0)

  await page.goto('/hub')
  await expect(indicator(page)).toHaveAttribute('aria-label', 'XMPP: Connected, North')
  await expect(other).toHaveCount(0)
  await page.getByTestId(`hub-card-${SOUTH}`).click()
  await expect(other).toHaveText('Connected to North')
  await shot(page, 'indicator-elsewhere')

  await indicator(page).click()
  await expect(panel(page)).toContainText(`tim@${NORTH}`)
  await shot(page, 'indicator-panel')
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(indicator(page)).toBeFocused()

  // From here it leads to the other site's modules.
  await indicator(page).click()
  await panel(page).getByRole('button', { name: 'Open modules' }).click()
  await onModules(page, NORTH)
  await expect(panel(page)).toHaveCount(0)
  await expect(other).toHaveCount(0)
  // Already there.
  await indicator(page).click()
  await expect(panel(page).getByRole('button')).toHaveText(['Login settings', 'Disconnect'])
  await page.keyboard.press('Escape')

  // Disconnecting stays on a page that works without the connection, and moves nothing in its header.
  await page.goto(`/site/${SOUTH}`)
  await expect(other).toBeVisible()
  const height = (await page.locator('header').boundingBox())!.height
  await disconnect(page)
  await expect(indicator(page)).toHaveAttribute('aria-label', 'XMPP: Not connected')
  await expect(other).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`/site/${SOUTH}$`))
  expect((await page.locator('header').boundingBox())!.height).toBe(height)
  await expect.poll(() => online.size).toBe(0)
  await shot(page, 'indicator-off')
})

test('disconnecting in the shell stays there', async ({ page }) => {
  await connected(page)
  await nav(page, 'shell').click()
  await expect(page.getByTestId('shell-modules')).toContainText('dome')
  await disconnect(page)
  await expect(hint(page)).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/shell/${NORTH}$`))
  await expect(page.getByTestId('shell-modules')).toHaveCount(0)
})

test('on a tablet, only the list has the indicator', async ({ page }) => {
  await connected(page)
  await page.setViewportSize({ width: 1180, height: 820 })
  await list(page).getByText('camera').first().click()
  await expect(page.getByTestId('module-title')).toBeVisible()
  await expect(indicator(page)).toHaveCount(1)
  await indicator(page).click()
  const box = (await panel(page).boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(1180)
  await shot(page, 'indicator-tablet')
})

test('with a saved password, the indicator connects without leaving the page', async ({ page }) => {
  await start(page)
  for (const site of [NORTH, SOUTH]) await page.addInitScript((jid) => localStorage.setItem(`capacitor-storage_pw:${jid}`, JSON.stringify('right')), `tim@${site}`)
  // The hub offers all sites with a login.
  await page.goto('/hub')
  await indicator(page).click()
  await expect(panel(page)).toContainText('Not connected')
  await expect(entry(page, 'Connect to')).toHaveText([/North/, /South/])
  await shot(page, 'panel-hub')
  await entry(page, 'Connect to South').click()
  await expect(panel(page)).toHaveCount(0)
  await expect(indicator(page)).toHaveAttribute('aria-label', 'XMPP: Connected, South')
  await expect(page).toHaveURL(/\/hub$/)

  // The page of a site only offers that one.
  await page.goto(`/site/${NORTH}`)
  await expect(page.getByTestId('connected-elsewhere')).toBeVisible()
  await indicator(page).click()
  await expect(panel(page).getByRole('button')).toHaveText([/Open modules/, /Login settings/, /^Disconnect$/])
  await entry(page, 'Disconnect').click()
  await indicator(page).click()
  await expect(entry(page, 'Connect to')).toHaveText([/North/])
  await entry(page, 'Connect to North').click()
  await expect(indicator(page)).toHaveAttribute('aria-label', 'XMPP: Connected, North')
  await expect(page).toHaveURL(new RegExp(`/site/${NORTH}$`))
  expect([...online]).toEqual([`tim@${NORTH}`])
})

test('without a saved password, the login leads back to the page, and a wrong one can be entered again', async ({ page }) => {
  await start(page)
  await page.goto(`/site/${NORTH}`)
  await indicator(page).click()
  await entry(page, 'Connect to North').click()
  await login(page, 'right')
  await expect(page).toHaveURL(new RegExp(`/site/${NORTH}$`))
  await expect(indicator(page)).toHaveAttribute('aria-label', 'XMPP: Connected, North')

  await disconnect(page)
  await page.evaluate((jid) => localStorage.setItem(`capacitor-storage_pw:${jid}`, JSON.stringify('wrong')), `tim@${NORTH}`)
  await indicator(page).click()
  await entry(page, 'Connect to North').click()
  await expect(panel(page)).toContainText('Authentication failed')
  await shot(page, 'panel-failed')
  await expect(entry(page, 'Enter password')).toBeVisible()
})

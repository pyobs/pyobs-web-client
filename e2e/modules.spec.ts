import { test, expect, type Page } from '@playwright/test'
import { CORS, KEYCLOAK, mockKeycloak } from './keycloakMock'

// The Modules page of a site: connecting and disconnecting, against a WebSocket that plays the part of an XMPP server that
// far (login and resource binding). Needs no XMPP server.

// Below a domain that may get the login token.
const NORTH = 'north.monet.uni-goettingen.de'
const SOUTH = 'south.monet.uni-goettingen.de'
const NEW = 'new.monet.uni-goettingen.de'

// Which accounts are connected right now.
const online = new Set<string>()

async function mockXmpp(page: Page, domain: string) {
  await page.routeWebSocket(`wss://${domain}/ws`, (ws) => {
    let user = ''
    ws.onMessage((raw) => {
      const text = String(raw)
      if (text.startsWith('<open')) {
        ws.send(`<open xmlns="urn:ietf:params:xml:ns:xmpp-framing" from="${domain}" id="s" version="1.0"/>`)
        const features = user
          ? '<bind xmlns="urn:ietf:params:xml:ns:xmpp-bind"/>'
          : '<mechanisms xmlns="urn:ietf:params:xml:ns:xmpp-sasl"><mechanism>PLAIN</mechanism></mechanisms>'
        ws.send(`<stream:features xmlns:stream="http://etherx.jabber.org/streams" xmlns="jabber:client">${features}</stream:features>`)
      } else if (text.startsWith('<auth')) {
        const [, name, password] = Buffer.from(/>([^<]*)</.exec(text)![1]!, 'base64').toString().split('\0')
        if (password !== 'right') {
          ws.send('<failure xmlns="urn:ietf:params:xml:ns:xmpp-sasl"><not-authorized/></failure>')
          return
        }
        user = `${name}@${domain}`
        ws.send('<success xmlns="urn:ietf:params:xml:ns:xmpp-sasl"/>')
      } else if (text.includes('xmpp-bind')) {
        const id = /id=['"]([^'"]*)/.exec(text)![1]
        online.add(user)
        ws.send(`<iq xmlns="jabber:client" type="result" id="${id}"><bind xmlns="urn:ietf:params:xml:ns:xmpp-bind"><jid>${user}/web</jid></bind></iq>`)
      } else if (text.startsWith('<close')) {
        online.delete(user)
        ws.send('<close xmlns="urn:ietf:params:xml:ns:xmpp-framing"/>')
        ws.close()
      }
    })
    ws.onClose(() => online.delete(user))
  })
}

async function start(page: Page) {
  online.clear()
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
    await mockXmpp(page, domain)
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
}

const card = (page: Page) => page.getByTestId('modules-card')
const button = (page: Page, name: string) => card(page).getByRole('button', { name, exact: true })

async function login(page: Page, password: string) {
  await page.getByPlaceholder('••••••••').fill(password)
  await page.getByRole('button', { name: /Connect$/ }).click()
}

test('connect, look at the site while connected, disconnect', async ({ page }) => {
  await start(page)
  await page.goto('/hub')
  await page.getByTestId(`hub-card-${NORTH}`).click()
  await page.getByTestId('site-nav-xmpp').click()
  await expect(page).toHaveURL(new RegExp(`/xmpp/${NORTH}$`))
  await expect(card(page)).toContainText('Observer')
  await expect(page.getByTestId('site-nav-connected')).toHaveCount(0)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/modules-off.png` })

  await button(page, 'Connect').click()
  await login(page, 'right')
  await expect(page.getByText('Dashboard').first()).toBeVisible()
  expect([...online]).toEqual([`tim@${NORTH}`])

  // Back to the site without disconnecting.
  await page.getByText('More', { exact: true }).click()
  await page.getByText('Sites', { exact: true }).click()
  await page.getByTestId(`hub-card-${NORTH}`).click()
  await expect(page.getByTestId('site-nav-connected')).toBeVisible()
  await page.getByTestId('site-nav-xmpp').click()
  await expect(card(page)).toContainText(`tim@${NORTH}`)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/modules-on.png` })
  await button(page, 'Open controls').click()
  await expect(page).toHaveURL(/\/$/)

  // "Disconnect" in the menu leads to the site, still signed in there, and says nothing about an error.
  await page.getByText('More', { exact: true }).click()
  await page.getByRole('button', { name: /Disconnect/ }).click()
  await expect(page).toHaveURL(new RegExp(`/xmpp/${NORTH}$`))
  await expect(button(page, 'Connect')).toBeVisible()
  await expect.poll(() => online.size).toBe(0)
  await page.waitForTimeout(300)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/site/${NORTH}$`))
})

test('connected to another site: the old connection ends before the new one', async ({ page }) => {
  await start(page)
  await page.goto(`/login?connect=tim@${NORTH}`)
  await login(page, 'right')
  await expect(page.getByText('Dashboard').first()).toBeVisible()
  await page.getByText('More', { exact: true }).click()
  await page.getByText('Sites', { exact: true }).click()
  await page.getByTestId(`hub-card-${SOUTH}`).click()
  await expect(page.getByTestId('site-nav-connected')).toHaveCount(0)
  await page.getByTestId('site-nav-xmpp').click()
  await expect(card(page)).toContainText('Connected to North')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/modules-other.png` })
  await button(page, 'Disconnect and connect here').click()
  await expect.poll(() => online.size).toBe(0)
  await login(page, 'right')
  await expect(page.getByText('Dashboard').first()).toBeVisible()
  await page.waitForTimeout(1500)
  expect([...online]).toEqual([`tim@${SOUTH}`])
})

test('a wrong password asks again, and the page disconnects itself', async ({ page }) => {
  await start(page)
  await page.goto(`/xmpp/${NORTH}`)
  await button(page, 'Connect').click()
  await login(page, 'wrong')
  await expect(page.getByText('Authentication failed')).toBeVisible()
  await login(page, 'right')
  await expect(page.getByText('Dashboard').first()).toBeVisible()
  await page.getByText('More', { exact: true }).click()
  await page.getByText('Sites', { exact: true }).click()
  await page.getByTestId(`hub-card-${NORTH}`).click()
  await page.getByTestId('site-nav-xmpp').click()
  await button(page, 'Disconnect').click()
  await expect(button(page, 'Connect')).toBeVisible()
  await expect.poll(() => online.size).toBe(0)
  await expect(page).toHaveURL(new RegExp(`/xmpp/${NORTH}$`))
})

test('a site without a saved login leads to the form', async ({ page }) => {
  await start(page)
  await page.goto(`/xmpp/${NEW}`)
  await button(page, 'Add login').click()
  await page.getByPlaceholder(`user@${NEW}`).fill(`tim@${NEW}`)
  await page.getByRole('button', { name: 'Continue' }).click()
  await login(page, 'right')
  await expect(page.getByText('Dashboard').first()).toBeVisible()
  expect([...online]).toEqual([`tim@${NEW}`])
})

import type { Page, Route } from '@playwright/test'
import { CORS, KEYCLOAK, mockKeycloak } from './keycloakMock'
import { mockXmpp, online, type XmppMock } from './xmppMock'

// A site with web-admin and XMPP, both mocked, each of which can be down. For the list of modules and the page of one.

export const SITE = 'north.monet.uni-goettingen.de'
const JID = `tim@${SITE}`
type Row = { name: string; status: string; comm_user: string | null; stats?: object | null; restarting?: boolean }
export type Admin = {
  // How it answers: a status, or not at all (`down`: refuses, `hang`: silence).
  state: number | 'down' | 'hang'
  hangingHost: string
  hosts: Record<string, Row[]>
  // start, stop and restart that were asked for.
  actions: string[]
}
export const running = (name: string, more: Partial<Row> = {}): Row => ({ name, status: 'running', comm_user: name, stats: { uptime_seconds: 3700 }, ...more })

export async function start(page: Page, options: { admin?: Partial<Admin>; noAdmin?: boolean; app?: number; path?: string; web?: boolean; xmpp?: (x: XmppMock) => void } = {}) {
  online.clear()
  const admin: Admin = {
    state: 200,
    hangingHost: '',
    actions: [],
    hosts: {
      mn1: [running('telescope', { comm_user: 'telescope-mn' }), running('camera'), running('lost'), running('eaf', { status: 'stopped', stats: null })],
      mn2: [running('weather', { status: 'failed', stats: null }), running('_test', { comm_user: 'camera', status: 'stopped', stats: null })],
    },
    ...options.admin,
  }
  await mockKeycloak(page)
  await page.route(`https://${SITE}/.well-known/pyobs.json`, (route) =>
    route.fulfill({
      headers: CORS,
      json: {
        version: 1, name: 'North', keycloak: KEYCLOAK, xmpp: { domain: SITE, websocket: `wss://${SITE}/ws` },
        services: [{ type: options.noAdmin ? 'portal' : 'admin', url: `https://admin.${SITE}/`, api: `https://admin.${SITE}/api/` }],
      },
    }),
  )
  await page.route(`https://admin.${SITE}/**`, async (route: Route) => {
    const url = new URL(route.request().url())
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (admin.state === 'hang') return
    if (admin.state === 'down') return route.abort('connectionrefused')
    const json = (body: object, status = 200) => route.fulfill({ status, headers: CORS, json: body })
    if (url.pathname.endsWith('/app/')) return json({ api_version: options.app ?? 1, bearer: true, features: ['status'] })
    if (admin.state !== 200) return json({ error: 'no' }, admin.state)
    if (url.pathname.endsWith('/app/me/')) return json({ username: 'tim', hosts: Object.keys(admin.hosts).map((name) => ({ name, label: name })) })
    const host = url.searchParams.get('host') ?? ''
    if (url.pathname.endsWith('/statuses/')) return host === admin.hangingHost ? undefined : json({ modules: admin.hosts[host] })
    if (route.request().method() === 'POST') {
      admin.actions.push(url.pathname.split('/').filter(Boolean).slice(-2).join(' '))
      return json({ success: true, output: '' })
    }
    return json({ lines: ['2026-12-27 14:00:00,000 [INFO] main.py:1 Started'] })
  })
  const xmpp = await mockXmpp(page, SITE, { 'telescope-mn': ['ITelescope'], camera: ['ICamera'], guest: ['IRoof'] })
  options.xmpp?.(xmpp)
  await page.addInitScript(([site, jid, web]) => {
    localStorage.setItem('pyobs_keycloak_used', '1')
    if (!web) localStorage.setItem('pyobs_app_features', '1')
    localStorage.setItem('pyobs_site_list', JSON.stringify([{ domain: site }]))
    localStorage.setItem('pyobs_xmpp_logins', JSON.stringify([{ jid }]))
    localStorage.setItem(`capacitor-storage_pw:${jid}`, JSON.stringify('right'))
  }, [SITE, JID, options.web ?? false] as const)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(options.path ?? `/xmpp/${SITE}`)
  return { admin, xmpp }
}

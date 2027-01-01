import { describe, it, expect } from 'vitest'
import { guardRoute, shellRedirect } from '../router/guard'

const dashboard = { name: 'dashboard', meta: { needs: ['xmpp' as const] } }
const login = { name: 'login', meta: {} }
const admin = { name: 'admin', fullPath: '/admin/iag50srv?x=1', meta: { needs: ['keycloak' as const] } }

describe('guardRoute', () => {
  it('sends a route needing XMPP to the login without a session', () => {
    expect(guardRoute(dashboard, 'disconnected')).toEqual({ name: 'login' })
    expect(guardRoute(dashboard, 'error')).toEqual({ name: 'login' })
  })

  it('lets it through while connected or connecting', () => {
    expect(guardRoute(dashboard, 'connected')).toBeUndefined()
    expect(guardRoute(dashboard, 'connecting')).toBeUndefined()
  })

  it('leaves the login only once connected', () => {
    expect(guardRoute(login, 'connected')).toEqual({ name: 'dashboard' })
    expect(guardRoute(login, 'disconnected')).toBeUndefined()
  })

  it('lets a Keycloak route through when signed in, with or without XMPP', () => {
    expect(guardRoute(admin, 'disconnected', 'signedIn')).toBeUndefined()
    expect(guardRoute(admin, 'connected', 'signedIn')).toBeUndefined()
  })

  it('waits while the Keycloak login is still being checked', () => {
    expect(guardRoute(admin, 'disconnected', 'loading')).toBeUndefined()
  })

  it('sends a Keycloak route to the account screen when signed out, remembering where it was', () => {
    expect(guardRoute(admin, 'connected', 'signedOut')).toEqual({
      name: 'account',
      query: { returnTo: '/admin/iag50srv?x=1' },
    })
    // not the XMPP login, even without XMPP
    expect(guardRoute(admin, 'disconnected', 'signedOut')).toEqual({
      name: 'account',
      query: { returnTo: '/admin/iag50srv?x=1' },
    })
  })

  it('asks for XMPP first when a route needs both', () => {
    const both = { name: 'both', fullPath: '/both', meta: { needs: ['xmpp' as const, 'keycloak' as const] } }
    expect(guardRoute(both, 'disconnected', 'signedOut')).toEqual({ name: 'login' })
    expect(guardRoute(both, 'connected', 'signedOut')).toEqual({ name: 'account', query: { returnTo: '/both' } })
    expect(guardRoute(both, 'connected', 'signedIn')).toBeUndefined()
  })

  it('ignores routes without needs', () => {
    expect(guardRoute({ name: 'account', meta: {} }, 'disconnected')).toBeUndefined()
  })

  it('sends the start screen to the hub for someone who signed in before and has no XMPP session', () => {
    expect(guardRoute(dashboard, 'disconnected', 'loading', true)).toEqual({ name: 'hub' })
    expect(guardRoute(dashboard, 'error', 'signedIn', true)).toEqual({ name: 'hub' })
  })

  it('keeps the dashboard for a connected or restoring XMPP session, and the login for others', () => {
    expect(guardRoute(dashboard, 'connected', 'signedIn', true)).toBeUndefined()
    expect(guardRoute(dashboard, 'connecting', 'signedIn', true)).toBeUndefined()
    expect(guardRoute(dashboard, 'disconnected', 'signedOut', false)).toEqual({ name: 'login' })
    // only the start screen is redirected
    expect(guardRoute({ name: 'shell', meta: { needs: ['xmpp' as const] } }, 'disconnected', 'signedIn', true)).toEqual({
      name: 'login',
    })
  })

  it('has the hub instead of the list of the login screen, which only asks for a password or a new login then', () => {
    expect(guardRoute(login, 'disconnected', 'signedIn', true)).toEqual({ name: 'hub' })
    expect(guardRoute(login, 'error', 'signedOut', true)).toEqual({ name: 'hub' })
    expect(guardRoute({ ...login, query: { connect: 'tim@a' } }, 'disconnected', 'signedIn', true)).toBeUndefined()
    expect(guardRoute({ ...login, query: { site: 'a' } }, 'disconnected', 'signedIn', true)).toBeUndefined()
    expect(guardRoute(login, 'disconnected', 'signedIn', false)).toBeUndefined()
  })

  it('does not loop: the hub is not redirected, signed in or not', () => {
    const hub = { name: 'hub', fullPath: '/hub', meta: { appOnly: true } }
    for (const account of ['signedIn', 'signedOut'] as const) expect(guardRoute(hub, 'disconnected', account, true, true)).toBeUndefined()
  })
})

describe('guardRoute, app-only screens', () => {
  const hub = { name: 'hub', fullPath: '/hub', meta: { needs: ['keycloak' as const], appOnly: true } }

  it('sends a browser to the start screen, signed in or not', () => {
    expect(guardRoute(hub, 'disconnected', 'signedIn')).toEqual({ name: 'dashboard' })
    expect(guardRoute(hub, 'disconnected', 'signedOut')).toEqual({ name: 'dashboard' })
  })

  it('treats them like any Keycloak route in the app', () => {
    expect(guardRoute(hub, 'disconnected', 'signedIn', true, true)).toBeUndefined()
    expect(guardRoute(hub, 'disconnected', 'signedOut', true, true)).toMatchObject({ name: 'account' })
  })
})

describe('guardRoute, modules as pages of the site', () => {
  const at = (name: string, xmpp: 'connected' | 'connecting' | 'error', site: string) =>
    guardRoute({ name, meta: { needs: ['xmpp' as const] } }, xmpp, 'signedIn', true, true, site)

  it('the old start screen, menu and logs lead to the pages of the connected site', () => {
    for (const xmpp of ['connected', 'connecting'] as const) {
      expect(at('dashboard', xmpp, 'a')).toEqual({ name: 'site-modules', params: { domain: 'a' } })
      expect(at('more', xmpp, 'a')).toEqual({ name: 'site-modules', params: { domain: 'a' } })
      expect(at('logging', xmpp, 'a')).toEqual({ name: 'site-logs', params: { domain: 'a' } })
    }
    for (const name of ['settings', 'module']) expect(at(name, 'connected', 'a')).toEqual({ name: 'site-modules', params: { domain: 'a' } })
    expect(at('events', 'connected', 'a')).toEqual({ name: 'site-events', params: { domain: 'a' } })
    expect(at('shell', 'connected', 'a')).toEqual({ name: 'site-shell', params: { domain: 'a' } })
  })
  it('stay without such a site, and without a connection it is the hub', () => {
    for (const name of ['dashboard', 'more', 'logging', 'settings', 'events', 'shell', 'module']) expect(at(name, 'connected', '')).toBeUndefined()
    expect(at('dashboard', 'error', 'a')).toEqual({ name: 'hub' })
  })
})

describe('shellRedirect: admin and module pages in the pages of the site', () => {
  const to = (name: string, params: Record<string, string>, inShell = true) => shellRedirect({ name, params }, (d) => inShell && d === 'a.example')

  it('leads the old addresses to the list and the page of the module', () => {
    expect(to('admin', { domain: 'a.example' })).toEqual({ name: 'site-modules', params: { domain: 'a.example' } })
    expect(to('admin-module', { domain: 'a.example', host: 'h', module: 'm' })).toEqual({
      name: 'site-process',
      params: { domain: 'a.example', host: 'h', module: 'm' },
    })
    expect(to('module', { jid: 'Dome@A.example/pyobs', tab: 'roof' })).toEqual({
      name: 'site-account',
      params: { domain: 'a.example', user: 'dome', tab: 'roof' },
    })
    expect(to('module', { jid: 'dome@a.example', tab: '' })).toEqual({ name: 'site-account', params: { domain: 'a.example', user: 'dome' } })
  })
  it('leaves the web version, other sites and other pages alone', () => {
    expect(to('admin', { domain: 'a.example' }, false)).toBeUndefined()
    expect(to('admin-module', { domain: 'b.example', host: 'h', module: 'm' })).toBeUndefined()
    expect(to('module', { jid: 'dome@b.example' })).toBeUndefined()
    expect(to('module', { jid: 'dome' })).toBeUndefined()
    expect(to('site-modules', { domain: 'a.example' })).toBeUndefined()
  })
})

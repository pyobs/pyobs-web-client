import { describe, it, expect } from 'vitest'
import { guardRoute } from '../router/guard'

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
})

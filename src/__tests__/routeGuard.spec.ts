import { describe, it, expect } from 'vitest'
import { guardRoute } from '../router/guard'

const dashboard = { name: 'dashboard', meta: { needs: ['xmpp' as const] } }
const login = { name: 'login', meta: {} }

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

  it('never lets a Keycloak route through yet', () => {
    expect(guardRoute({ name: 'x', meta: { needs: ['keycloak'] } }, 'connected')).toEqual({ name: 'login' })
  })

  it('ignores routes without needs', () => {
    expect(guardRoute({ name: 'keycloak', meta: {} }, 'disconnected')).toBeUndefined()
  })
})

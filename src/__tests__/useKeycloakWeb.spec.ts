import { describe, it, expect, beforeEach, vi } from 'vitest'
import { seedLoginServer } from './seedLoginServer'

// The web start: when it may redirect to Keycloak on its own, and what a login leaves behind.

const manager = {
  getUser: vi.fn(),
  clearStaleState: vi.fn(),
  signinRedirect: vi.fn(),
  signinRedirectCallback: vi.fn(),
  signoutRedirect: vi.fn(),
  removeUser: vi.fn(),
}

vi.mock('oidc-client-ts', () => {
  class ErrorResponse extends Error {
    error: string
    error_description: string | null = null
    state: unknown
    constructor(args: { error: string; state?: unknown }) {
      super(args.error)
      this.error = args.error
      this.state = args.state
    }
  }
  return {
    ErrorResponse,
    UserManager: vi.fn(function () {
      return manager
    }),
    InMemoryWebStorage: class {},
    WebStorageStateStore: class {},
  }
})
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }))
vi.mock('@capacitor/app', () => ({ App: { getInfo: vi.fn(), addListener: vi.fn() } }))
vi.mock('@capacitor/browser', () => ({ Browser: { open: vi.fn(), close: vi.fn() } }))

const USED = 'pyobs_keycloak_used'
const TRIED = 'pyobs_keycloak_silent_tried'

async function fresh() {
  vi.resetModules()
  const { ErrorResponse } = await import('oidc-client-ts')
  const { useKeycloak } = await import('../composables/useKeycloak')
  return { ErrorResponse, keycloak: useKeycloak() }
}

describe('useKeycloak on the web', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    localStorage.clear()
    seedLoginServer()
    sessionStorage.clear()
    window.history.replaceState(null, '', '/dashboard')
    manager.getUser.mockResolvedValue(null)
    manager.clearStaleState.mockResolvedValue(undefined)
    manager.signinRedirect.mockResolvedValue(undefined)
  })

  it('never redirects someone who has not logged in here before', async () => {
    const { keycloak } = await fresh()
    await keycloak.initialize()
    expect(manager.signinRedirect).not.toHaveBeenCalled()
    expect(keycloak.status.value).toBe('signedOut')
  })

  it('tries one silent login for a returning user, remembering the page', async () => {
    localStorage.setItem(USED, '1')
    window.history.replaceState(null, '', '/module/camera?x=1')
    const { keycloak } = await fresh()
    await keycloak.initialize()
    expect(manager.signinRedirect).toHaveBeenCalledWith({ prompt: 'none', state: { returnTo: '/module/camera?x=1' } })
    expect(sessionStorage.getItem(TRIED)).not.toBeNull()
  })

  it('does not try again in the same tab', async () => {
    localStorage.setItem(USED, '1')
    sessionStorage.setItem(TRIED, '1')
    const { keycloak } = await fresh()
    await keycloak.initialize()
    expect(manager.signinRedirect).not.toHaveBeenCalled()
    expect(keycloak.status.value).toBe('signedOut')
  })

  it('does not redirect when tokens are still there', async () => {
    localStorage.setItem(USED, '1')
    manager.getUser.mockResolvedValue({ access_token: 'a', profile: { sub: 'x', preferred_username: 'alice' } })
    const { keycloak } = await fresh()
    await keycloak.initialize()
    expect(manager.signinRedirect).not.toHaveBeenCalled()
    expect(keycloak.username.value).toBe('alice')
  })

  it('a login marks the browser as used, allows a later silent try and keeps the return path', async () => {
    sessionStorage.setItem(TRIED, '1')
    window.history.replaceState(null, '', '/auth/callback?code=c&state=s')
    manager.signinRedirectCallback.mockResolvedValue({
      profile: { sub: 'x', preferred_username: 'alice' },
      state: { returnTo: '/admin' },
    })
    const { keycloak } = await fresh()
    await keycloak.initialize()
    expect(keycloak.status.value).toBe('signedIn')
    expect(localStorage.getItem(USED)).not.toBeNull()
    expect(sessionStorage.getItem(TRIED)).toBeNull()
    expect(window.location.search).toBe('')
    expect(keycloak.takeReturnTo()).toBe('/admin')
    expect(keycloak.takeReturnTo()).toBeNull()
  })

  it('ignores a return path that leaves the app', async () => {
    window.history.replaceState(null, '', '/auth/callback?code=c&state=s')
    manager.signinRedirectCallback.mockResolvedValue({
      profile: { sub: 'x' },
      state: { returnTo: '//evil.example/x' },
    })
    const { keycloak } = await fresh()
    await keycloak.initialize()
    expect(keycloak.takeReturnTo()).toBeNull()
  })

  it('a failed silent login ends signed out, quietly, and still knows where to go', async () => {
    localStorage.setItem(USED, '1')
    sessionStorage.setItem(TRIED, '1')
    window.history.replaceState(null, '', '/auth/callback?error=login_required&state=s')
    const { ErrorResponse, keycloak } = await fresh()
    manager.signinRedirectCallback.mockRejectedValue(
      new ErrorResponse({ error: 'login_required', state: { returnTo: '/module/camera' } } as never),
    )
    await keycloak.initialize()
    expect(keycloak.status.value).toBe('signedOut')
    expect(keycloak.error.value).toBe('')
    expect(keycloak.takeReturnTo()).toBe('/module/camera')
    // no second attempt in this tab
    expect(sessionStorage.getItem(TRIED)).not.toBeNull()
  })

  it('logout forgets that this browser logged in', async () => {
    localStorage.setItem(USED, '1')
    manager.signoutRedirect.mockResolvedValue(undefined)
    const { keycloak } = await fresh()
    await keycloak.logout()
    expect(localStorage.getItem(USED)).toBeNull()
  })

  it('sends the return path with a login, only if it stays in the app', async () => {
    const { keycloak } = await fresh()
    await keycloak.login('/admin/iag50srv')
    expect(manager.signinRedirect).toHaveBeenLastCalledWith({ state: { returnTo: '/admin/iag50srv' } })
    await keycloak.login('https://evil.example/')
    expect(manager.signinRedirect).toHaveBeenLastCalledWith({ state: { returnTo: null } })
  })

  it('does nothing without a chosen login server', async () => {
    localStorage.clear()
    window.history.replaceState(null, '', '/auth/callback?code=c&state=s')
    const { keycloak } = await fresh()
    await keycloak.initialize()
    expect(keycloak.status.value).toBe('signedOut')
    expect(manager.signinRedirectCallback).not.toHaveBeenCalled()
    await keycloak.login('/admin')
    expect(manager.signinRedirect).not.toHaveBeenCalled()
    expect(keycloak.error.value).toBe('No login server chosen.')
  })

  it('changing the login server forgets it and that this browser logged in', async () => {
    localStorage.setItem(USED, '1')
    sessionStorage.setItem(TRIED, '1')
    const { keycloak } = await fresh()
    await keycloak.initialize()
    await keycloak.changeLoginServer()
    expect(localStorage.getItem('pyobs_login_server')).toBeNull()
    expect(localStorage.getItem('pyobs_login_trust')).toBeNull()
    expect(localStorage.getItem(USED)).toBeNull()
  })

  it('keeps the login server while signed in', async () => {
    manager.getUser.mockResolvedValue({ access_token: 'a', profile: { sub: 'x' } })
    const { keycloak } = await fresh()
    await keycloak.initialize()
    await keycloak.changeLoginServer()
    expect(localStorage.getItem('pyobs_login_server')).not.toBeNull()
  })

  it('expire forgets the tokens without going to Keycloak', async () => {
    manager.getUser.mockResolvedValue({ access_token: 'a', profile: { sub: 'x' } })
    const { keycloak } = await fresh()
    await keycloak.initialize()
    await keycloak.expire()
    expect(manager.removeUser).toHaveBeenCalled()
    expect(manager.signoutRedirect).not.toHaveBeenCalled()
    expect(keycloak.status.value).toBe('signedOut')
  })
})

import { describe, it, expect, beforeEach, vi } from 'vitest'
import './seedLoginServer'

const manager = {
  getUser: vi.fn(),
  signinSilent: vi.fn(),
  signoutRedirect: vi.fn(),
  removeUser: vi.fn(),
}

vi.mock('oidc-client-ts', () => {
  class ErrorResponse extends Error {
    error: string
    error_description: string | null = null
    constructor(args: { error: string }) {
      super(args.error)
      this.error = args.error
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

const { ErrorResponse } = await import('oidc-client-ts')
const { useKeycloak } = await import('../composables/useKeycloak')
const { loadHubCache, saveSiteCache } = await import('../features/hub/hubCache')

function user(expiresIn: number, token = 'access', refreshToken: string | undefined = 'refresh') {
  return { access_token: token, expires_in: expiresIn, refresh_token: refreshToken, profile: { sub: 'x' } }
}

describe('useKeycloak', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('returns a valid token without refreshing', async () => {
    manager.getUser.mockResolvedValue(user(300))
    expect(await useKeycloak().accessToken()).toBe('access')
    expect(manager.signinSilent).not.toHaveBeenCalled()
  })

  it('refreshes an expired token once for parallel callers', async () => {
    manager.getUser.mockResolvedValue(user(0))
    manager.signinSilent.mockResolvedValue(user(300, 'new'))
    const { accessToken } = useKeycloak()
    expect(await Promise.all([accessToken(), accessToken()])).toEqual(['new', 'new'])
    expect(manager.signinSilent).toHaveBeenCalledTimes(1)
  })

  it('signs out when there is no refresh token', async () => {
    manager.getUser.mockResolvedValue({ ...user(0), refresh_token: undefined })
    const { accessToken, status } = useKeycloak()
    expect(await accessToken()).toBeNull()
    expect(manager.removeUser).toHaveBeenCalled()
    expect(status.value).toBe('signedOut')
  })

  it('signs out when the refresh token is rejected', async () => {
    manager.getUser.mockResolvedValue(user(0))
    manager.signinSilent.mockRejectedValue(new ErrorResponse({ error: 'invalid_grant' }))
    const { accessToken, status } = useKeycloak()
    expect(await accessToken()).toBeNull()
    expect(manager.removeUser).toHaveBeenCalled()
    expect(status.value).toBe('signedOut')
  })

  it('keeps the login on a network error, without passing the raw error on', async () => {
    manager.getUser.mockResolvedValue(user(0))
    const raw = Object.assign(new Error('Failed to fetch'), { form: 'refresh_token=secret' })
    manager.signinSilent.mockRejectedValue(raw)
    const thrown = await useKeycloak().accessToken().catch((e: unknown) => e)
    expect(thrown).not.toBe(raw)
    expect((thrown as Error).message).toBe('Failed to fetch')
    expect(manager.removeUser).not.toHaveBeenCalled()
  })

  it('forgets the tokens when logout cannot reach Keycloak', async () => {
    manager.signoutRedirect.mockRejectedValue(new Error('offline'))
    const { logout, status } = useKeycloak()
    await logout()
    expect(manager.removeUser).toHaveBeenCalled()
    expect(status.value).toBe('signedOut')
  })

  it('logout does what needs the login first, and goes on if that fails', async () => {
    const { beforeLogout } = await import('../utils/beforeLogout')
    const seen: number[] = []
    beforeLogout(async () => {
      seen.push(manager.signoutRedirect.mock.calls.length)
      throw new Error('offline')
    })
    manager.signoutRedirect.mockClear().mockResolvedValue(undefined)
    const { logout, status } = useKeycloak()
    await logout()
    expect(seen).toEqual([0])
    expect(manager.signoutRedirect).toHaveBeenCalledTimes(1)
    expect(status.value).toBe('signedOut')
  })

  it('logout leaves nothing of the sites, not even what was read until the tokens were gone', async () => {
    saveSiteCache('before.example', { hosts: [] })
    manager.signoutRedirect.mockImplementation(async () => {
      expect(loadHubCache()).toEqual({})
      saveSiteCache('late.example', { hosts: [] })
    })
    await useKeycloak().logout()
    expect(loadHubCache()).toEqual({})
  })
})

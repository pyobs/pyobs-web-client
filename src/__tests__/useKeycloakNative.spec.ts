import { beforeEach, describe, expect, it, vi } from 'vitest'
import './seedLoginServer'

// The login on a phone: it comes back as an address the app is opened with.

const manager = { getUser: vi.fn(), clearStaleState: vi.fn(async () => {}), signinRedirectCallback: vi.fn() }
vi.mock('oidc-client-ts', () => ({
  ErrorResponse: class extends Error {},
  UserManager: vi.fn(function () {
    return manager
  }),
  InMemoryWebStorage: class {},
  WebStorageStateStore: class {},
}))
let opened: (event: { url: string }) => void = () => {}
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }))
vi.mock('@capacitor/app', () => ({ App: { getInfo: async () => ({ id: 'org.pyobs.app' }), addListener: vi.fn(async (_name: string, listener: typeof opened) => void (opened = listener)) } }))
vi.mock('@capacitor/browser', () => ({ Browser: { open: vi.fn(async () => {}), close: vi.fn(async () => {}) } }))
vi.mock('@aparajita/capacitor-secure-storage', () => ({ SecureStorage: {} }))

const { useKeycloak } = await import('../composables/useKeycloak')
const { loadHubCache, saveSiteCache } = await import('../features/hub/hubCache')
const { isRefused, setRefused } = await import('../features/hub/siteAccess')

describe('a new login on a phone', () => {
  beforeEach(() => manager.getUser.mockResolvedValue(null))

  it('leaves nothing of a login before that ended without a sign-out', async () => {
    const { initialize, status, username } = useKeycloak()
    await initialize()
    expect(status.value).toBe('signedOut')
    saveSiteCache('a.example', { hosts: [] })
    setRefused('a.example', 'admin', true)
    manager.signinRedirectCallback.mockResolvedValue({ access_token: 'x', profile: { sub: '1', preferred_username: 'other' } })
    opened({ url: 'org.pyobs.app:/callback?code=1&state=2' })
    await vi.waitFor(() => expect(status.value).toBe('signedIn'))
    expect(username.value).toBe('other')
    expect(loadHubCache()).toEqual({})
    expect(isRefused('a.example', 'admin')).toBe(false)
  })

  it('a failed one changes nothing', async () => {
    saveSiteCache('a.example', { hosts: [] })
    manager.signinRedirectCallback.mockRejectedValue(new Error('no'))
    opened({ url: 'org.pyobs.app:/callback?code=1&state=2' })
    await vi.waitFor(() => expect(useKeycloak().status.value).toBe('signedOut'))
    expect(loadHubCache()).toHaveProperty(['a.example'])
  })
})

import { describe, it, expect, beforeEach, vi } from 'vitest'
import './seedLoginServer'

const keycloak = {
  accessToken: vi.fn(),
  expire: vi.fn(),
}

vi.mock('@/composables/useKeycloak', () => ({ useKeycloak: () => keycloak }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
  CapacitorHttp: { request: vi.fn() },
}))

const { keycloakFetch, TokenDestinationError } = await import('../utils/keycloakFetch')

const URL_OK = 'https://admin.iag50srv.astro.physik.uni-goettingen.de/api/statuses/'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const fetchMock = vi.fn()

// The options of the n-th request.
function init(n: number): RequestInit {
  return (fetchMock.mock.calls[n] as [string, RequestInit])[1]
}

describe('keycloakFetch', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubGlobal('fetch', fetchMock)
    keycloak.accessToken.mockResolvedValue('token-1')
  })

  it('refuses a destination that may not get a token, without any request', async () => {
    await expect(keycloakFetch('https://evil.example.org/api/')).rejects.toBeInstanceOf(TokenDestinationError)
    await expect(keycloakFetch('http://admin.iag50srv.astro.physik.uni-goettingen.de/api/')).rejects.toBeInstanceOf(
      TokenDestinationError,
    )
    expect(fetchMock).not.toHaveBeenCalled()
    expect(keycloak.accessToken).not.toHaveBeenCalled()
  })

  it('sends the token without cookies and does not follow redirects', async () => {
    fetchMock.mockResolvedValue(json({ modules: [] }))
    const result = await keycloakFetch(URL_OK)
    expect(result).toEqual({ status: 200, data: { modules: [] }, available: true })
    expect((init(0).headers as Record<string, string>).Authorization).toBe('Bearer token-1')
    expect(init(0).credentials).toBe('omit')
    expect(init(0).redirect).toBe('error')
  })

  it('posts a JSON body', async () => {
    fetchMock.mockResolvedValue(json({ success: true }))
    await keycloakFetch(URL_OK, { method: 'POST', body: { warmup: true } })
    expect(init(0).method).toBe('POST')
    expect(init(0).body).toBe('{"warmup":true}')
  })

  it('patches with a JSON body', async () => {
    fetchMock.mockResolvedValue(json({ ok: true }))
    await keycloakFetch(URL_OK, { method: 'PATCH', body: { priority: 3 } })
    expect(init(0).method).toBe('PATCH')
    expect(init(0).body).toBe('{"priority":3}')
  })

  it('refreshes once after a 401 and retries', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 401)).mockResolvedValueOnce(json({ ok: 1 }))
    keycloak.accessToken.mockResolvedValueOnce('token-1').mockResolvedValueOnce('token-2')
    const result = await keycloakFetch(URL_OK)
    expect(result.status).toBe(200)
    expect(keycloak.accessToken).toHaveBeenLastCalledWith({ refresh: true })
    expect((init(1).headers as Record<string, string>).Authorization).toBe(
      'Bearer token-2',
    )
    expect(keycloak.expire).not.toHaveBeenCalled()
  })

  it('signs out when the retry is refused too, and does not try a third time', async () => {
    fetchMock.mockResolvedValue(json({}, 401))
    keycloak.accessToken.mockResolvedValueOnce('token-1').mockResolvedValueOnce('token-2')
    const result = await keycloakFetch(URL_OK)
    expect(result.status).toBe(401)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(keycloak.expire).toHaveBeenCalledTimes(1)
  })

  it('signs out when the refresh gives no token', async () => {
    fetchMock.mockResolvedValue(json({}, 401))
    keycloak.accessToken.mockResolvedValueOnce('token-1').mockResolvedValueOnce(null)
    await keycloakFetch(URL_OK)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(keycloak.expire).toHaveBeenCalledTimes(1)
  })

  it('passes a 403 on as it is, without signing out', async () => {
    fetchMock.mockResolvedValue(json({ error: 'Not available with a token' }, 403))
    const result = await keycloakFetch(URL_OK)
    expect(result).toEqual({ status: 403, data: { error: 'Not available with a token' }, available: true })
    expect(keycloak.expire).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('counts an HTML answer as not available', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Login</html>', { status: 200 }))
    expect(await keycloakFetch(URL_OK)).toEqual({ status: 200, data: null, available: false })
  })

  it('counts a refused redirect or a network error as not available', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await keycloakFetch(URL_OK)).toEqual({ status: 0, data: null, available: false })
  })

  it('answers 401 without a request when nobody is signed in', async () => {
    keycloak.accessToken.mockResolvedValue(null)
    expect((await keycloakFetch(URL_OK)).status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not sign out after a second 401 when expireOnRejected is false', async () => {
    fetchMock.mockResolvedValue(json({}, 401))
    keycloak.accessToken.mockResolvedValueOnce('token-1').mockResolvedValueOnce('token-2')
    const result = await keycloakFetch(URL_OK, { expireOnRejected: false })
    expect(result.status).toBe(401)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(keycloak.expire).not.toHaveBeenCalled()
  })

  it('does not sign out when the refresh gives no token and expireOnRejected is false', async () => {
    fetchMock.mockResolvedValue(json({}, 401))
    keycloak.accessToken.mockResolvedValueOnce('token-1').mockResolvedValueOnce(null)
    await keycloakFetch(URL_OK, { expireOnRejected: false })
    expect(keycloak.expire).not.toHaveBeenCalled()
  })

  it('sets no timeout by default and a signal when asked', async () => {
    fetchMock.mockResolvedValue(json({}))
    await keycloakFetch(URL_OK)
    expect(init(0).signal).toBeUndefined()
    await keycloakFetch(URL_OK, { timeoutMs: 5000 })
    expect(init(1).signal).toBeInstanceOf(AbortSignal)
  })

  it('reports a timeout as not available and timed out', async () => {
    fetchMock.mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'))
    expect(await keycloakFetch(URL_OK, { timeoutMs: 5000 })).toEqual({
      status: 0,
      data: null,
      available: false,
      timedOut: true,
    })
  })

  it('does not call a network error a timeout', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const result = await keycloakFetch(URL_OK, { timeoutMs: 5000 })
    expect(result.timedOut).toBeUndefined()
  })
})

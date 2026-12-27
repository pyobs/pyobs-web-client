import { beforeEach, describe, expect, it, vi } from 'vitest'
import './seedLoginServer'

// Images through the request with the login token: on the web, and with Android's native HTTP.
const native = { on: false, request: vi.fn() }
vi.mock('@/composables/useKeycloak', () => ({ useKeycloak: () => ({ accessToken: async () => 'token-1', expire: vi.fn() }) }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => native.on },
  CapacitorHttp: { request: (o: unknown) => native.request(o) },
}))
const { keycloakFetch } = await import('../utils/keycloakFetch')

const URL_OK = 'https://archive.iag50srv.astro.physik.uni-goettingen.de/frames/1/preview/'
const fetchMock = vi.fn()
beforeEach(() => {
  vi.resetAllMocks()
  native.on = false
  vi.stubGlobal('fetch', fetchMock)
})

describe('an image with the login token', () => {
  it('is a data address on the web', async () => {
    // more than one piece
    const bytes = new Uint8Array(20_000).map((_, i) => i % 256)
    fetchMock.mockResolvedValue(new Response(bytes, { headers: { 'Content-Type': 'image/png' } }))
    const result = await keycloakFetch(URL_OK, { image: true })
    expect(result).toEqual({ status: 200, data: `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`, available: true })
    // Django REST framework answers 406 to `Accept: image/png`
    expect((fetchMock.mock.calls[0] as [string, { headers: Record<string, string> }])[1].headers).toMatchObject({ Accept: '*/*', Authorization: 'Bearer token-1' })
  })
  it('is not there for an error or a login page', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"detail":"no"}', { status: 404, headers: { 'Content-Type': 'application/json' } }))
    expect(await keycloakFetch(URL_OK, { image: true })).toEqual({ status: 404, data: null, available: false })
    fetchMock.mockResolvedValueOnce(new Response('<html>', { headers: { 'Content-Type': 'text/html' } }))
    expect(await keycloakFetch(URL_OK, { image: true })).toEqual({ status: 200, data: null, available: false })
  })
  it('comes as base64 with line breaks on Android', async () => {
    native.on = true
    native.request.mockResolvedValueOnce({ status: 200, data: 'AAEC\nAwQF\n', headers: { 'content-type': 'image/png' } })
    expect(await keycloakFetch(URL_OK, { image: true })).toEqual({ status: 200, data: 'data:image/png;base64,AAECAwQF', available: true })
    expect(native.request).toHaveBeenCalledWith(expect.objectContaining({ responseType: 'blob' }))
    native.request.mockResolvedValueOnce({ status: 500, data: '<html>', headers: { 'Content-Type': 'text/html' } })
    expect(await keycloakFetch(URL_OK, { image: true })).toEqual({ status: 500, data: null, available: false })
  })
})

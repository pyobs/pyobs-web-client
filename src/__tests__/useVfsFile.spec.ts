import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import './seedLoginServer'

// Files of the modules, from an endpoint in the site file or one entered by hand.
const SITE = 'iag50srv.astro.physik.uni-goettingen.de'
const OTHER = 'elsewhere.example'
const jid = ref('')
const status = ref('signedIn')
const accessToken = vi.fn()
const expire = vi.fn()
const fetchMock = vi.fn()
vi.mock('@/composables/useXmpp', () => ({ useXmpp: () => ({ jid }) }))
vi.mock('@/composables/useKeycloak', () => ({ useKeycloak: () => ({ status, accessToken, expire }) }))
// A native build, so that the tokens entered by hand are stored.
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true }, CapacitorHttp: { request: vi.fn() } }))

const site = (domain: string) => ({
  version: 1,
  services: [
    { type: 'vfs', root: 'cache', url: `https://${domain}/pyobs/filecache/`, login: true },
    { type: 'vfs', root: 'open', url: `https://${domain}/open` },
  ],
})
localStorage.setItem('pyobs_sites', JSON.stringify({ [SITE]: site(SITE), [OTHER]: site(OTHER) }))
const { useVfsConfig } = await import('../composables/useVfsConfig')
const { useVfsFile } = await import('../composables/useVfsFile')

const headersOf = (call: number) => (fetchMock.mock.calls[call] as [string, { headers: Record<string, string> }])[1].headers
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  accessToken.mockResolvedValue('login-token')
  status.value = 'signedIn'
  jid.value = `tim@${SITE}/web`
})

describe('the VFS endpoints of the site file', () => {
  it('belong to the site of the login, and one that wants the login is only there if its domain may get it', () => {
    expect(useVfsConfig().siteEndpoints.value).toEqual([
      { root: 'cache', baseUrl: `https://${SITE}/pyobs/filecache/`, login: true },
      { root: 'open', baseUrl: `https://${SITE}/open` },
    ])
    expect(useVfsConfig(`tim@${OTHER}`).siteEndpoints.value.map((e) => e.root)).toEqual(['open'])
    expect(useVfsConfig('tim@unknown.example').siteEndpoints.value).toEqual([])
    jid.value = ''
    expect(useVfsConfig().siteEndpoints.value).toEqual([])
  })

  it('load with the login, or without if they do not want it', async () => {
    fetchMock.mockImplementation(async () => new Response(new Uint8Array([7])))
    expect(await useVfsFile().loadVfsFile('/cache/a.fits')).toEqual({ bytes: new Uint8Array([7]) })
    expect(fetchMock.mock.calls[0]![0]).toBe(`https://${SITE}/pyobs/filecache/a.fits`)
    expect(headersOf(0).Authorization).toBe('Bearer login-token')
    await useVfsFile().loadVfsFile('/open/b.fits')
    expect(fetchMock.mock.calls[1]![0]).toBe(`https://${SITE}/open/b.fits`)
    expect(headersOf(1).Authorization).toBeUndefined()
  })

  it('give way to one entered by hand, which never gets the login', async () => {
    jid.value = `hand@${SITE}/web`
    const config = useVfsConfig()
    await config.addEndpoint({ root: 'cache', baseUrl: 'https://my.example/', token: 'mine' })
    expect(config.siteEndpoints.value.map((e) => e.root)).toEqual(['open'])
    fetchMock.mockImplementation(async () => new Response(new Uint8Array([7])))
    await useVfsFile().loadVfsFile('/cache/a.fits')
    expect(fetchMock.mock.calls[0]![0]).toBe('https://my.example/a.fits')
    expect(headersOf(0).Authorization).toBe('Bearer mine')
    await config.updateEndpoint(0, { root: 'cache2', baseUrl: 'https://my.example/' })
    await useVfsFile().loadVfsFile('/cache2/a.fits')
    expect(headersOf(1).Authorization).toBe('Bearer mine')
    expect(accessToken).not.toHaveBeenCalled()
  })

  it('say why a file is not there, without ending the login', async () => {
    const error = async (path = '/cache/a.fits') => (await useVfsFile().loadVfsFile(path)).error
    fetchMock.mockImplementation(async () => new Response('', { status: 401 }))
    expect(await error()).toBe('Your pyobs account may not load files from this site.')
    expect(expire).not.toHaveBeenCalled()
    fetchMock.mockImplementation(async () => new Response('', { status: 404 }))
    expect(await error()).toContain('HTTP 404')
    expect(await error('/open/a.fits')).toContain('HTTP 404')
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await error()).toContain('no answer')
    expect(await error('/nothing/a.fits')).toContain('No VFS endpoint configured')
    status.value = 'signedOut'
    accessToken.mockResolvedValue(null)
    expect(await error()).toContain('Sign in with your pyobs account')
  })
})

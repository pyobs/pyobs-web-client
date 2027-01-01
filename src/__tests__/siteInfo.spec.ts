import { describe, it, expect, vi, afterEach } from 'vitest'
import { fetchSiteInfo, parseSiteInfo } from '../utils/siteInfo'

const ISSUER = 'https://auth.example.org/realms/pyobs'

const file = {
  version: 1,
  name: 'Telescope',
  xmpp: { domain: 'site.example', websocket: 'wss://site.example/ws' },
  keycloak: { issuer: ISSUER, client_id: 'pyobs-app' },
  services: [
    { type: 'portal', url: 'https://observe.site.example/', api: 'https://observe.site.example/api/' },
    { type: 'weather', url: 'https://weather.site.example/' },
  ],
}

const parse = (raw: unknown) => parseSiteInfo(raw, 'site.example', ISSUER)

describe('parseSiteInfo', () => {
  it('reads a valid file', () => {
    expect(parse(file)).toEqual({
      site: {
        name: 'Telescope',
        xmpp: { websocket: 'wss://site.example/ws' },
        keycloak: { issuer: ISSUER, clientId: 'pyobs-app' },
        services: file.services,
      },
      warnings: [],
    })
  })

  it('reads a logo on the domain of the site, and ignores any other', () => {
    expect(parse({ ...file, logo: 'https://site.example/logo.png' }).site?.logo).toBe('https://site.example/logo.png')
    for (const logo of ['https://other.example/logo.png', 'http://site.example/logo.png', 'data:image/png;base64,AAAA', '/logo.png', 5]) {
      const result = parse({ ...file, logo })
      expect(result.site).toEqual(parse(file).site)
      expect(result.warnings).toHaveLength(1)
    }
  })

  it('reads a site location', () => {
    const location = { latitude: 51.56, longitude: 9.94, timezone: 'Europe/Berlin' }
    expect(parse({ ...file, location }).site?.location).toEqual(location)
  })

  it('ignores an invalid site location with a warning', () => {
    const bad = [
      { latitude: 91, longitude: 9, timezone: 'Europe/Berlin' },
      { latitude: 51, longitude: 181, timezone: 'Europe/Berlin' },
      { latitude: '51', longitude: 9, timezone: 'Europe/Berlin' },
      { latitude: 51, longitude: 9, timezone: 'Mars/Olympus' },
      { latitude: 51, longitude: 9 },
      'nowhere',
    ]
    for (const location of bad) {
      const result = parse({ ...file, location })
      expect(result.site?.location).toBeUndefined()
      expect(result.warnings).toHaveLength(1)
    }
  })

  it('ignores unknown fields', () => {
    expect(parse({ ...file, future: true })).toEqual(parse(file))
  })

  it('does not use an unknown version or a non-object', () => {
    for (const raw of [{ ...file, version: 2 }, [], 'x', null]) {
      const result = parse(raw)
      expect(result.site).toBeUndefined()
      expect(result.warnings).toHaveLength(1)
    }
  })

  it('takes any https login server, with or without a client', () => {
    const issuer = 'https://auth.other.example/realms/x'
    const result = parseSiteInfo({ ...file, keycloak: { issuer } }, 'site.example', '')
    expect(result.site?.keycloak).toEqual({ issuer })
    expect(result.warnings).toEqual([])
  })

  it.each(['http://auth.example.org/realms/pyobs', 'https://user@auth.example.org/', 'https://auth.example.org/?a=1', 'nonsense'])(
    'drops the login server %s, keeping the rest',
    (issuer) => {
      const result = parseSiteInfo({ ...file, keycloak: { issuer } }, 'site.example', '')
      expect(result.site?.keycloak).toBeUndefined()
      expect(result.site?.services).toHaveLength(2)
      expect(result.warnings).toHaveLength(1)
    },
  )

  it('takes only the pinned login server in a build that pins one', () => {
    const result = parse({ ...file, keycloak: { issuer: 'https://evil.example/realms/pyobs', client_id: 'x' } })
    expect(result.site?.keycloak).toBeUndefined()
    expect(result.site?.services).toHaveLength(2)
    expect(result.warnings).toHaveLength(1)
  })

  it.each([
    'ws://site.example/ws',
    'wss://evil.example/ws',
    'wss://evilsite.example/ws',
    'wss://site.example.evil.example/ws',
    'wss://site.example@evil.example/ws',
  ])('drops the WebSocket URL %s', (websocket) => {
    const result = parse({ ...file, xmpp: { websocket } })
    expect(result.site?.xmpp).toBeUndefined()
    expect(result.warnings).toHaveLength(1)
  })

  it('reads several webcams with name and interval, and drops what does not fit', () => {
    const cam = { type: 'webcam', name: 'Inside', url: 'https://site.example/webcams/inside', interval: 30 }
    const services = [
      cam,
      { ...cam, name: 5, interval: '30' },
      { ...cam, interval: 0 },
      { ...cam, url: 'https://elsewhere.example/cam' },
      { ...cam, url: 'http://site.example/cam' },
    ]
    const result = parse({ ...file, services })
    expect(result.site?.services).toEqual([cam, { type: 'webcam', url: cam.url }, { type: 'webcam', url: cam.url, name: 'Inside' }])
    expect(result.warnings).toHaveLength(2)
  })

  it('reads whether an image service wants the login, only `true` counts', () => {
    const image = { type: 'image', url: 'https://site.example/latest-image/' }
    const services = [{ ...image, login: true }, { ...image, login: 'true' }, { ...image, login: 1 }, image, { ...image, url: 'https://elsewhere.example/latest-image/', login: true }]
    const result = parse({ ...file, services })
    expect(result.site?.services).toEqual([{ ...image, login: true }, image, image, image])
    expect(result.warnings).toHaveLength(1)
  })

  it('reads the roots of the VFS, with the login if they want it', () => {
    const cache = { type: 'vfs', root: 'cache', url: 'https://site.example/pyobs/filecache/' }
    const services = [
      { ...cache, login: true },
      { ...cache, root: 'other', login: 'true' },
      { type: 'vfs', url: cache.url },
      { ...cache, root: 'a/b' },
      { ...cache, url: 'https://elsewhere.example/filecache/' },
      // `root` is for this type only
      { type: 'image', url: 'https://site.example/latest-image/', root: 'cache' },
    ]
    const result = parse({ ...file, services })
    expect(result.site?.services).toEqual([{ ...cache, login: true }, { ...cache, root: 'other' }, { type: 'image', url: 'https://site.example/latest-image/' }])
    expect(result.warnings).toHaveLength(3)
  })

  it('drops services that are not https on this domain', () => {
    const result = parse({
      ...file,
      services: [
        { type: 'portal', url: 'http://observe.site.example/' },
        { type: 'admin', url: 'https://admin.evil.example/' },
        { type: 'weather', url: 'https://weather.site.example/', api: 'https://evil.example/api/' },
        { nonsense: true },
      ],
    })
    expect(result.site?.services).toEqual([{ type: 'weather', url: 'https://weather.site.example/' }])
    expect(result.warnings).toHaveLength(2)
  })
})

describe('fetchSiteInfo', () => {
  afterEach(() => vi.unstubAllGlobals())

  const respond = (status: number, body = '', url = '') =>
    vi.fn().mockResolvedValue({ status, ok: status === 200, url, text: async () => body })

  it('asks the well-known path over https', async () => {
    const fetch = respond(200, JSON.stringify(file))
    vi.stubGlobal('fetch', fetch)
    expect(await fetchSiteInfo('site.example')).toEqual({ kind: 'file', raw: file })
    expect(fetch.mock.calls[0]![0]).toBe('https://site.example/.well-known/pyobs.json')
  })

  it('reports no file for a 404 or a page that is not JSON', async () => {
    vi.stubGlobal('fetch', respond(404))
    expect(await fetchSiteInfo('site.example')).toEqual({ kind: 'none' })
    vi.stubGlobal('fetch', respond(200, '<!doctype html>'))
    expect(await fetchSiteInfo('site.example')).toEqual({ kind: 'none' })
  })

  it('reports unreachable on a timeout, a server error or a redirect to http', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('timeout', 'TimeoutError')))
    expect(await fetchSiteInfo('site.example')).toEqual({ kind: 'unreachable' })
    vi.stubGlobal('fetch', respond(500))
    expect(await fetchSiteInfo('site.example')).toEqual({ kind: 'unreachable' })
    vi.stubGlobal('fetch', respond(200, JSON.stringify(file), 'http://site.example/pyobs.json'))
    expect(await fetchSiteInfo('site.example')).toEqual({ kind: 'unreachable' })
  })

  it('does not fetch anything that is not a plain host name', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    for (const domain of ['', 'a/b', 'user@host', 'host?x=1']) {
      expect(await fetchSiteInfo(domain)).toEqual({ kind: 'none' })
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('takes reservations of a portal only if they are exactly true', () => {
    const portal = (reservations: unknown, type = 'portal') =>
      parseSiteInfo({ version: 1, services: [{ type, url: 'https://observe.site.example/', reservations }] }, 'site.example').site?.services[0]
    expect(portal(true)).toEqual({ type: 'portal', url: 'https://observe.site.example/', reservations: true })
    for (const value of [false, 1, 'true', undefined]) expect(portal(value)).not.toHaveProperty('reservations')
    expect(portal(true, 'admin')).not.toHaveProperty('reservations')
  })
})

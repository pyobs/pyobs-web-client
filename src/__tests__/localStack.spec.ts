import { describe, it, expect, vi, afterEach } from 'vitest'
import { isLocalDomain } from '../utils/localStack'
import { mayReceiveToken } from '../utils/tokenDestinations'

describe('local stack, off (every release build)', () => {
  it('is not a local domain, and gets no token', () => {
    expect(isLocalDomain('localhost')).toBe(false)
    expect(mayReceiveToken('http://localhost:8097/api/')).toBe(false)
    expect(mayReceiveToken('https://localhost/api/')).toBe(false)
  })
})

describe('local stack, on', () => {
  it('knows only localhost', () => {
    expect(isLocalDomain('localhost', '8099')).toBe(true)
    expect(isLocalDomain('LocalHost', '8099')).toBe(true)
    expect(isLocalDomain('127.0.0.1', '8099')).toBe(false)
    expect(isLocalDomain('evil.localhost', '8099')).toBe(false)
  })

  it('lets a token go over http to localhost only', () => {
    const on = (url: string) => mayReceiveToken(url, [], '8099')
    expect(on('http://localhost:8097/api/')).toBe(true)
    expect(on('http://localhost.evil.example/api/')).toBe(false)
    expect(on('http://192.168.0.5:8097/api/')).toBe(false)
    expect(on('http://user:pw@localhost:8097/api/')).toBe(false)
    // the site domains still need https
    expect(mayReceiveToken('http://admin.iag50srv.astro.physik.uni-goettingen.de/api/', undefined, '8099')).toBe(false)
  })
})

describe('site file of the local stack', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  async function siteInfo() {
    vi.stubEnv('VITE_LOCAL_STACK', '8099')
    vi.resetModules()
    return import('../utils/siteInfo')
  }

  it('is read over http from the given port, and its services may be http on localhost', async () => {
    const { parseSiteInfo } = await siteInfo()
    const { site } = parseSiteInfo(
      {
        version: 1,
        name: 'Local',
        services: [
          { type: 'portal', url: 'http://localhost:8097/', api: 'http://localhost:8097/api/' },
          { type: 'admin', url: 'http://elsewhere.example/', api: 'http://elsewhere.example/api/' },
        ],
      },
      'localhost',
    )
    expect(site?.services.map((s) => s.type)).toEqual(['portal'])
    expect(site?.services[0]?.api).toBe('http://localhost:8097/api/')

    const get = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', get)
    const { fetchSiteInfo } = await siteInfo()
    await fetchSiteInfo('localhost')
    expect(get.mock.calls[0]?.[0]).toBe('http://localhost:8099/.well-known/pyobs.json')
  })
})

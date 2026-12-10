import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref } from 'vue'

const sites = ref<{ domain: string }[]>([])
const files: Record<string, unknown> = {}
vi.mock('@/composables/useSiteList', () => ({ useSiteList: () => ({ sites }) }))
vi.mock('@/composables/useSites', () => ({ useSites: () => ({ getSite: (d: string) => ({ site: files[d] }) }), SITE_MAX_AGE_MS: 3600000 }))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }))

const ISSUER = 'https://auth.example.org/realms/pyobs'
const file = (domains: string[]) => ({ version: 1, login_servers: [{ issuer: ISSUER, client_id: 'app', token_domains: domains }] })

const fetchMock = vi.fn()
const answer = (status: number, body: unknown = '') =>
  fetchMock.mockResolvedValue({ status, ok: status === 200, url: '', text: async () => JSON.stringify(body) })

async function fresh() {
  vi.resetModules()
  const { useLoginServer, tokenDomains } = await import('../composables/useLoginServer')
  return { server: useLoginServer(), tokenDomains }
}

describe('useLoginServer', () => {
  beforeEach(() => {
    localStorage.clear()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    sites.value = []
  })
  afterEach(() => vi.unstubAllGlobals())

  it('starts without a server, and without any token domain', async () => {
    const { server, tokenDomains } = await fresh()
    expect(server.chosen.value).toBeNull()
    expect(tokenDomains()).toEqual([])
  })

  it('lists the login servers of the saved sites', async () => {
    files['a.org'] = { name: 'A', keycloak: { issuer: ISSUER }, services: [] }
    files['b.org'] = { keycloak: { issuer: ISSUER }, services: [] }
    files['c.org'] = { keycloak: { issuer: 'https://other.example/realms/x' }, services: [] }
    files['d.org'] = { services: [] }
    sites.value = [{ domain: 'a.org' }, { domain: 'b.org' }, { domain: 'c.org' }, { domain: 'd.org' }]
    const { server } = await fresh()
    expect(server.candidates()).toEqual([
      { issuer: ISSUER, sites: [{ domain: 'a.org', name: 'A' }, { domain: 'b.org', name: 'b.org' }] },
      { issuer: 'https://other.example/realms/x', sites: [{ domain: 'c.org', name: 'c.org' }] },
    ])
  })

  it('stores a confirmed server with its list, read from the issuer\'s host', async () => {
    answer(200, file(['a.org']))
    const { server, tokenDomains } = await fresh()
    expect(await server.accept(ISSUER, 'a.org')).toBeNull()
    expect(fetchMock.mock.calls[0]![0]).toBe('https://auth.example.org/.well-known/pyobs.json')
    expect(server.chosen.value?.clientId).toBe('app')
    expect(tokenDomains()).toEqual(['a.org'])
  })

  it('stores nothing when the server has no file or cannot be reached', async () => {
    const { server } = await fresh()
    answer(404)
    expect(await server.accept(ISSUER, 'a.org')).toMatch(/not set up/)
    fetchMock.mockRejectedValue(new Error('offline'))
    expect(await server.accept(ISSUER, 'a.org')).toMatch(/reached/)
    expect(server.chosen.value).toBeNull()
  })

  it('takes a new list, keeps it when unreachable, and drops it when the file is gone', async () => {
    answer(200, file(['a.org']))
    const { server, tokenDomains } = await fresh()
    await server.accept(ISSUER, 'a.org')

    answer(200, file(['a.org', 'b.org']))
    await server.refresh()
    expect(tokenDomains()).toEqual(['a.org', 'b.org'])

    fetchMock.mockRejectedValue(new Error('offline'))
    await server.refresh()
    expect(tokenDomains()).toEqual(['a.org', 'b.org'])

    answer(404)
    await server.refresh()
    expect(tokenDomains()).toEqual([])
    expect(server.listsNothing.value).toBe(true)
    expect(server.chosen.value).not.toBeNull()
  })

  it('asks again only after an hour', async () => {
    answer(200, file(['a.org']))
    const { server } = await fresh()
    await server.accept(ISSUER, 'a.org')
    await server.refreshStale()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await server.refreshStale(0)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('forgets server and list', async () => {
    answer(200, file(['a.org']))
    const { server, tokenDomains } = await fresh()
    await server.accept(ISSUER, 'a.org')
    server.forget()
    expect(server.chosen.value).toBeNull()
    expect(tokenDomains()).toEqual([])
    expect(localStorage.length).toBe(0)
  })

  describe('an install from before', () => {
    const LEGACY = 'https://auth.monet.uni-goettingen.de/realms/pyobs'

    it('keeps its server and domains without being asked, if it has signed in', async () => {
      localStorage.setItem('pyobs_keycloak_used', '1')
      const { server, tokenDomains } = await fresh()
      // Exactly these two: the stored login is found by them.
      expect(server.chosen.value).toMatchObject({ issuer: LEGACY, clientId: 'pyobs-app' })
      expect(tokenDomains()).toContain('monet.saao.ac.za')
    })

    it('replaces the old list with the server\'s first answer', async () => {
      localStorage.setItem('pyobs_keycloak_used', '1')
      answer(200, { version: 1, login_servers: [{ issuer: LEGACY, client_id: 'pyobs-app', token_domains: ['new.org'] }] })
      const { server, tokenDomains } = await fresh()
      await server.refreshStale()
      expect(tokenDomains()).toEqual(['new.org'])
    })

    it('gets nothing if it never signed in', async () => {
      const { server } = await fresh()
      expect(server.chosen.value).toBeNull()
    })

    it('does not overwrite a server chosen since', async () => {
      answer(200, file(['a.org']))
      await (await fresh()).server.accept(ISSUER, 'a.org')
      localStorage.setItem('pyobs_keycloak_used', '1')
      expect((await fresh()).server.chosen.value?.issuer).toBe(ISSUER)
    })
  })
})

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import './seedLoginServer'

const sites: Record<string, { site?: { services: { type: string; url: string; api?: string }[] } }> = {}
const fetchAppInfo = vi.fn()

vi.mock('@/composables/useSites', () => ({ useSites: () => ({ getSite: (d: string) => sites[d] ?? { warnings: [] }, ensureSite: async () => {} }) }))
vi.mock('@/composables/useKeycloak', () => ({
  useKeycloak: () => ({ status: { value: 'signedOut' }, hasLoggedInBefore: () => false }),
}))
vi.mock('@/composables/useSiteList', () => ({ useSiteList: () => ({ activeSite: { value: undefined } }) }))
vi.mock('@/features/admin/api', async (original) => ({
  ...(await original<typeof import('../features/admin/api')>()),
  fetchAppInfo,
}))

const { checkAdmin, hasAdminFeature, isAdminAvailable, adminApi, resetAdminChecks, RECHECK_MS } = await import('../features/admin/useAdminSite')

const DOMAIN = 'iag50srv.astro.physik.uni-goettingen.de'
const API = `https://admin.${DOMAIN}/api/`

describe('admin capability detection', () => {
  beforeEach(() => {
    resetAdminChecks()
    fetchAppInfo.mockReset()
    for (const key of Object.keys(sites)) delete sites[key]
  })

  it('is available with an admin service, a token domain and a matching server', async () => {
    sites[DOMAIN] = { site: { services: [{ type: 'admin', url: API, api: API }] } }
    fetchAppInfo.mockResolvedValue({ apiVersion: 1, bearer: true, features: [] })
    await checkAdmin(DOMAIN)
    expect(isAdminAvailable(DOMAIN)).toBe(true)
    expect(adminApi(DOMAIN)).toBe(API)
  })

  it('knows what the server can do', async () => {
    sites[DOMAIN] = { site: { services: [{ type: 'admin', url: API, api: API }] } }
    expect(hasAdminFeature(DOMAIN, 'all_logs')).toBe(false)
    fetchAppInfo.mockResolvedValue({ apiVersion: 1, bearer: true, features: ['logs', 'all_logs'] })
    await checkAdmin(DOMAIN)
    expect(hasAdminFeature(DOMAIN, 'all_logs')).toBe(true)
    expect(hasAdminFeature(DOMAIN, 'state')).toBe(false)
  })

  it('is not available without an admin service or api, and asks nobody', async () => {
    sites[DOMAIN] = { site: { services: [{ type: 'admin', url: API }] } }
    await checkAdmin(DOMAIN)
    expect(isAdminAvailable(DOMAIN)).toBe(false)
    expect(fetchAppInfo).not.toHaveBeenCalled()
  })

  it('is not available on a domain that may not get a token', async () => {
    sites['evil.example.org'] = {
      site: { services: [{ type: 'admin', url: 'https://evil.example.org/api/', api: 'https://evil.example.org/api/' }] },
    }
    await checkAdmin('evil.example.org')
    expect(isAdminAvailable('evil.example.org')).toBe(false)
    expect(fetchAppInfo).not.toHaveBeenCalled()
  })

  it.each([
    ['unknown api_version', { apiVersion: 2, bearer: true, features: [] }],
    ['no bearer support', { apiVersion: 1, bearer: false, features: [] }],
    ['no answer', null],
  ])('is not available with %s', async (_name, info) => {
    sites[DOMAIN] = { site: { services: [{ type: 'admin', url: API, api: API }] } }
    fetchAppInfo.mockResolvedValue(info)
    await checkAdmin(DOMAIN)
    expect(isAdminAvailable(DOMAIN)).toBe(false)
  })

  it('asks once per site and session when it works', async () => {
    sites[DOMAIN] = { site: { services: [{ type: 'admin', url: API, api: API }] } }
    fetchAppInfo.mockResolvedValue({ apiVersion: 1, bearer: true, features: [] })
    await checkAdmin(DOMAIN)
    await checkAdmin(DOMAIN)
    expect(fetchAppInfo).toHaveBeenCalledTimes(1)
  })

  describe('a site that did not answer', () => {
    beforeEach(() => {
      vi.useFakeTimers()
      sites[DOMAIN] = { site: { services: [{ type: 'admin', url: API, api: API }] } }
      fetchAppInfo.mockResolvedValue(null)
    })
    afterEach(() => vi.useRealTimers())

    it('is not asked again within a minute, unless forced', async () => {
      await checkAdmin(DOMAIN)
      await checkAdmin(DOMAIN)
      expect(fetchAppInfo).toHaveBeenCalledTimes(1)
      fetchAppInfo.mockResolvedValue({ apiVersion: 1, bearer: true, features: [] })
      await checkAdmin(DOMAIN, { force: true })
      expect(fetchAppInfo).toHaveBeenCalledTimes(2)
      expect(isAdminAvailable(DOMAIN)).toBe(true)
    })

    it('is asked again after a minute', async () => {
      await checkAdmin(DOMAIN)
      vi.advanceTimersByTime(RECHECK_MS + 1)
      await checkAdmin(DOMAIN)
      expect(fetchAppInfo).toHaveBeenCalledTimes(2)
    })

    it('is not asked again by a forced check when it is available', async () => {
      fetchAppInfo.mockResolvedValue({ apiVersion: 1, bearer: true, features: [] })
      await checkAdmin(DOMAIN)
      await checkAdmin(DOMAIN, { force: true })
      expect(fetchAppInfo).toHaveBeenCalledTimes(1)
    })
  })
})

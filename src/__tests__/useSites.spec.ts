import { describe, it, expect, vi, beforeEach } from 'vitest'

const fetchSiteInfo = vi.fn()
vi.mock('../utils/siteInfo', async (original) => ({
  ...(await original<typeof import('../utils/siteInfo')>()),
  fetchSiteInfo,
}))

// The cache is read once at module load.
async function freshSites() {
  vi.resetModules()
  const { useSites } = await import('../composables/useSites')
  return useSites()
}

const file = { version: 1, name: 'Telescope', services: [] }

beforeEach(() => {
  localStorage.clear()
  fetchSiteInfo.mockReset()
})

describe('useSites', () => {
  it('keeps the file across restarts and while the site is unreachable', async () => {
    fetchSiteInfo.mockResolvedValue({ kind: 'file', raw: file })
    await (await freshSites()).refreshSite('Site.example')

    const { getSite, refreshSite } = await freshSites()
    expect(getSite('site.example').site?.name).toBe('Telescope')
    fetchSiteInfo.mockResolvedValue({ kind: 'unreachable' })
    await refreshSite('site.example')
    expect(getSite('site.example').site?.name).toBe('Telescope')
  })

  it('forgets the file once the site has none', async () => {
    const { getSite, refreshSite } = await freshSites()
    fetchSiteInfo.mockResolvedValue({ kind: 'file', raw: file })
    await refreshSite('site.example')
    fetchSiteInfo.mockResolvedValue({ kind: 'none' })
    await refreshSite('site.example')
    expect(getSite('site.example')).toEqual({ warnings: [] })
  })

  it('asks only once before connecting, and shares a running request', async () => {
    const { ensureSite } = await freshSites()
    fetchSiteInfo.mockResolvedValue({ kind: 'none' })
    await Promise.all([ensureSite('site.example'), ensureSite('site.example')])
    await ensureSite('site.example')
    expect(fetchSiteInfo).toHaveBeenCalledTimes(1)
  })
})

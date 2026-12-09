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

  describe('refreshStale', () => {
    it('asks once, then not again within the hour, and again after it', async () => {
      vi.useFakeTimers()
      try {
        fetchSiteInfo.mockResolvedValue({ kind: 'file', raw: file })
        const { refreshStale } = await freshSites()
        await refreshStale('site.example')
        await refreshStale('Site.Example')
        expect(fetchSiteInfo).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(59 * 60_000)
        await refreshStale('site.example')
        expect(fetchSiteInfo).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(2 * 60_000)
        await refreshStale('site.example')
        expect(fetchSiteInfo).toHaveBeenCalledTimes(2)
      } finally {
        vi.useRealTimers()
      }
    })

    it('asks again at once when the site was not reached, but also counts a site without a file as read', async () => {
      const { refreshStale } = await freshSites()
      fetchSiteInfo.mockResolvedValue({ kind: 'unreachable' })
      await refreshStale('down.example')
      await refreshStale('down.example')
      expect(fetchSiteInfo).toHaveBeenCalledTimes(2)
      fetchSiteInfo.mockReset()
      fetchSiteInfo.mockResolvedValue({ kind: 'none' })
      await refreshStale('plain.example')
      await refreshStale('plain.example')
      expect(fetchSiteInfo).toHaveBeenCalledTimes(1)
    })

    it('gives the cache as a ref, so a change can be watched', async () => {
      fetchSiteInfo.mockResolvedValue({ kind: 'file', raw: file })
      const { refreshSite, sites } = await freshSites()
      expect(sites.value).toEqual({})
      await refreshSite('site.example')
      expect(sites.value['site.example']).toEqual(file)
    })
  })
})

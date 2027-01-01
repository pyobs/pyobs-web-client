import { describe, it, expect, beforeEach, vi } from 'vitest'

// The stores are read once at module load, so a fresh copy of the module after seeding localStorage.
async function importFresh() {
  vi.resetModules()
  return await import('../composables/useWeatherWidgets')
}

beforeEach(() => localStorage.clear())

describe('siteWeatherInstances', () => {
  const entry = (domain: string, label?: string) => ({ domain, ...(label ? { label } : {}) })
  const weather = (domain: string) => ({ type: 'weather', url: `https://weather.${domain}/`, api: `https://weather.${domain}/api/` })

  it('lists the weather service of every site with a site file, also without an XMPP login', async () => {
    localStorage.setItem(
      'pyobs_site_list',
      JSON.stringify([
        entry('iag50srv.example.org', 'IAG 50cm'),
        entry('monet.example.org'),
        entry('plain.example.org'),
        entry('noweather.example.org'),
      ]),
    )
    localStorage.setItem(
      'pyobs_sites',
      JSON.stringify({
        'iag50srv.example.org': { version: 1, name: 'IAG50', services: [weather('iag50srv.example.org')] },
        'monet.example.org': { version: 1, name: 'MONET South', services: [weather('monet.example.org')] },
        'noweather.example.org': { version: 1, name: 'No weather', services: [] },
      }),
    )
    const { siteWeatherInstances } = await importFresh()
    // the site label first, else the name in the site file
    expect(siteWeatherInstances()).toEqual([
      { url: 'https://weather.iag50srv.example.org/', label: 'IAG 50cm' },
      { url: 'https://weather.monet.example.org/', label: 'MONET South' },
    ])
  })

  it('is empty without sites or site files', async () => {
    const { siteWeatherInstances } = await importFresh()
    expect(siteWeatherInstances()).toEqual([])
  })
})

describe('syncWeatherWidgets', () => {
  it('hands the widgets the site file instances at the start, and again when a site file arrives', async () => {
    vi.resetModules()
    const sync = vi.fn(async () => {})
    const fetchSiteInfo = vi.fn(async () => ({
      kind: 'file' as const,
      raw: { version: 1, name: 'MONET', services: [{ type: 'weather', url: 'https://weather.monet.example.org/' }] },
    }))
    vi.doMock('@/native/weatherWidget', async (original) => ({
      ...(await original<typeof import('../native/weatherWidget')>()),
      syncWeatherInstances: sync,
    }))
    vi.doMock('../utils/siteInfo', async (original) => ({ ...(await original<typeof import('../utils/siteInfo')>()), fetchSiteInfo }))
    try {
      localStorage.setItem('pyobs_site_list', JSON.stringify([{ domain: 'monet.example.org' }]))
      for (const key of ['pyobs_site_linked_apps', 'pyobs_linked_apps']) localStorage.setItem(key, '{}')
      const { syncWeatherWidgets } = await import('../composables/useWeatherWidgets')
      const { useSites } = await import('../composables/useSites')
      await syncWeatherWidgets()
      expect(sync).toHaveBeenLastCalledWith([])
      // The links of older versions are gone.
      expect(Object.keys(localStorage).filter((key) => key.includes('linked_apps'))).toEqual([])

      await useSites().refreshSite('monet.example.org')
      await Promise.resolve()
      expect(sync).toHaveBeenLastCalledWith([{ url: 'https://weather.monet.example.org/', label: 'MONET' }])
    } finally {
      vi.doUnmock('@/native/weatherWidget')
      vi.doUnmock('../utils/siteInfo')
    }
  })
})

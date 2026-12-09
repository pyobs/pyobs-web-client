import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref } from 'vue'

const jid = ref('')

vi.mock('@/composables/useXmpp', () => ({
  useXmpp: () => ({ jid }),
}))

const KEY = 'pyobs_linked_apps'

// The store is read once at module load (module-level singleton), so the load-time migration can
// only be exercised by seeding localStorage first and importing a fresh copy of the module.
async function importFresh() {
  vi.resetModules()
  return await import('../composables/useLinkedApps')
}

beforeEach(() => {
  localStorage.clear()
  jid.value = ''
})

describe('guessKind', () => {
  it('treats weather.<domain> hosts as weather instances', async () => {
    const { guessKind } = await importFresh()
    expect(guessKind('https://weather.monet.saao.ac.za')).toBe('weather')
    expect(guessKind('https://weather.iag50srv.astro.physik.uni-goettingen.de/')).toBe('weather')
  })

  it('treats everything else, including unparseable URLs, as other', async () => {
    const { guessKind } = await importFresh()
    expect(guessKind('https://observe.example.com')).toBe('other')
    expect(guessKind('https://example.com/weather')).toBe('other')
    expect(guessKind('not a url')).toBe('other')
  })
})

describe('migrateLinkedApps', () => {
  it('backfills a missing kind and keeps an explicit one', async () => {
    const { migrateLinkedApps } = await importFresh()
    const { store, changed } = migrateLinkedApps({
      'a@x': [
        { label: 'Weather', url: 'https://weather.x' },
        { label: 'Portal', url: 'https://observe.x' },
        { label: 'Not weather', url: 'https://weather.y', kind: 'other' },
      ],
    })
    expect(changed).toBe(true)
    expect(store['a@x']!.map((a) => a.kind)).toEqual(['weather', 'other', 'other'])
  })

  it('reports no change once every entry has a kind', async () => {
    const { migrateLinkedApps } = await importFresh()
    const { changed } = migrateLinkedApps({ 'a@x': [{ label: 'W', url: 'https://weather.x', kind: 'weather' }] })
    expect(changed).toBe(false)
  })
})

describe('useLinkedApps', () => {
  it('migrates entries stored before kind existed and writes them back', async () => {
    localStorage.setItem(KEY, JSON.stringify({ 'old@x': [{ label: 'Weather', url: 'https://weather.x' }] }))
    const { useLinkedApps } = await importFresh()
    expect(JSON.parse(localStorage.getItem(KEY)!)['old@x'][0].kind).toBe('weather')

    jid.value = 'old@x/pyobs'
    const { linkedApps } = useLinkedApps()
    expect(linkedApps.value[0]!.kind).toBe('weather')
  })

  it('seeds a new account with the weather link marked as weather', async () => {
    const { useLinkedApps } = await importFresh()
    jid.value = 'new@example.org/pyobs'
    const { linkedApps } = useLinkedApps()
    expect(linkedApps.value.map((a) => [a.label, a.kind])).toEqual([
      ['Weather', 'weather'],
      ['Portal', 'other'],
      ['Web Admin', 'other'],
    ])
  })

  it('persists kind on added and updated links', async () => {
    localStorage.setItem(KEY, JSON.stringify({ 'u@x': [] }))
    const { useLinkedApps } = await importFresh()
    jid.value = 'u@x/pyobs'
    const { linkedApps, addLink, updateLink } = useLinkedApps()

    addLink({ label: 'IAG', url: 'https://wx.example.org', kind: 'weather' })
    expect(JSON.parse(localStorage.getItem(KEY)!)['u@x'][0].kind).toBe('weather')

    updateLink(0, { ...linkedApps.value[0]!, kind: 'other' })
    expect(JSON.parse(localStorage.getItem(KEY)!)['u@x'][0].kind).toBe('other')
  })
})

describe('siteWeatherInstances', () => {
  const profile = (id: string, domain: string, label?: string) => ({
    id,
    domain,
    ...(label ? { label } : {}),
    services: {},
  })
  const weather = (domain: string) => ({ type: 'weather', url: `https://weather.${domain}/`, api: `https://weather.${domain}/api/` })

  it('lists the weather service of every profile with a site file, also without an XMPP login', async () => {
    localStorage.setItem(
      'pyobs_profiles',
      JSON.stringify([
        profile('1', 'iag50srv.example.org', 'IAG 50cm'),
        profile('2', 'monet.example.org'),
        profile('3', 'plain.example.org'),
        profile('4', 'noweather.example.org'),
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
    // the profile name first, else the name in the site file
    expect(siteWeatherInstances()).toEqual([
      { url: 'https://weather.iag50srv.example.org/', label: 'IAG 50cm' },
      { url: 'https://weather.monet.example.org/', label: 'MONET South' },
    ])
  })

  it('is empty without profiles or site files', async () => {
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
      localStorage.setItem('pyobs_profiles', JSON.stringify([{ id: '1', domain: 'monet.example.org', services: {} }]))
      const { syncWeatherWidgets } = await import('../composables/useLinkedApps')
      const { useSites } = await import('../composables/useSites')
      await syncWeatherWidgets()
      expect(sync).toHaveBeenLastCalledWith({}, {}, [])

      await useSites().refreshSite('monet.example.org')
      await Promise.resolve()
      expect(sync).toHaveBeenLastCalledWith({}, {}, [{ url: 'https://weather.monet.example.org/', label: 'MONET' }])
    } finally {
      vi.doUnmock('@/native/weatherWidget')
      vi.doUnmock('../utils/siteInfo')
    }
  })
})

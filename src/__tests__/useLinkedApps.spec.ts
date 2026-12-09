import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref } from 'vue'

const jid = ref('')

vi.mock('@/composables/useXmpp', () => ({
  useXmpp: () => ({ jid }),
}))

const KEY = 'pyobs_site_linked_apps'
const OLD_KEY = 'pyobs_linked_apps'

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
    localStorage.setItem(KEY, JSON.stringify({ x: [{ label: 'Weather', url: 'https://weather.x' }] }))
    const { useLinkedApps } = await importFresh()
    expect(JSON.parse(localStorage.getItem(KEY)!)['x'][0].kind).toBe('weather')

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
    localStorage.setItem(KEY, JSON.stringify({ x: [] }))
    const { useLinkedApps } = await importFresh()
    jid.value = 'u@x/pyobs'
    const { linkedApps, addLink, updateLink } = useLinkedApps()

    addLink({ label: 'IAG', url: 'https://wx.example.org', kind: 'weather' })
    expect(JSON.parse(localStorage.getItem(KEY)!)['x'][0].kind).toBe('weather')

    updateLink(0, { ...linkedApps.value[0]!, kind: 'other' })
    expect(JSON.parse(localStorage.getItem(KEY)!)['x'][0].kind).toBe('other')
  })
})

describe('links by site', () => {
  it('migrates the per-JID store of 0.19.0 to one list per domain, as a union without duplicates', async () => {
    localStorage.setItem(
      OLD_KEY,
      JSON.stringify({
        'tim@a.example': [{ label: 'Weather', url: 'https://weather.a.example', kind: 'weather' }, { label: 'Mine', url: 'https://m', kind: 'other' }],
        'op@a.example': [{ label: 'Weather', url: 'https://weather.a.example', kind: 'weather' }, { label: 'Shared', url: 'https://s', kind: 'other' }],
        'u@b.example': [{ label: 'Portal', url: 'https://observe.b.example', kind: 'other' }],
      }),
    )
    await importFresh()
    const migrated = JSON.parse(localStorage.getItem(KEY)!)
    expect(migrated['a.example'].map((a: { label: string }) => a.label)).toEqual(['Weather', 'Mine', 'Shared'])
    expect(migrated['b.example']).toHaveLength(1)
    expect(localStorage.getItem(OLD_KEY)).not.toBeNull()
  })

  it('does not migrate again once the new store exists', async () => {
    localStorage.setItem(KEY, JSON.stringify({ x: [] }))
    localStorage.setItem(OLD_KEY, JSON.stringify({ 'u@y': [{ label: 'L', url: 'https://l', kind: 'other' }] }))
    await importFresh()
    expect(Object.keys(JSON.parse(localStorage.getItem(KEY)!))).toEqual(['x'])
  })

  it('copies a changed list to every login of the domain in the old store, for a downgrade', async () => {
    localStorage.setItem('pyobs_xmpp_logins', JSON.stringify([{ jid: 'tim@x' }, { jid: 'op@x/res' }, { jid: 'u@y' }]))
    localStorage.setItem(KEY, JSON.stringify({ x: [] }))
    const { useLinkedApps } = await importFresh()
    jid.value = 'tim@x/pyobs'
    useLinkedApps().addLink({ label: 'L', url: 'https://l', kind: 'other' })
    const old = JSON.parse(localStorage.getItem(OLD_KEY)!)
    expect(old['tim@x']).toHaveLength(1)
    expect(old['op@x']).toHaveLength(1)
    expect(old['u@y']).toBeUndefined()
  })

  it('also serves a site without an XMPP login: the active site when nothing is connected', async () => {
    localStorage.setItem('pyobs_site_list', JSON.stringify([{ domain: 'monet.example.org' }]))
    localStorage.setItem('pyobs_active_site', 'monet.example.org')
    const { useLinkedApps } = await importFresh()
    const { linkedApps } = useLinkedApps()
    expect(linkedApps.value.map((a) => a.label)).toEqual(['Weather', 'Portal', 'Web Admin'])
  })

  it('removes the links of a removed site', async () => {
    localStorage.setItem(KEY, JSON.stringify({ x: [{ label: 'L', url: 'https://l', kind: 'other' }], y: [] }))
    const { removeLinkedApps } = await importFresh()
    removeLinkedApps('X')
    expect(Object.keys(JSON.parse(localStorage.getItem(KEY)!))).toEqual(['y'])
  })
})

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
      const { syncWeatherWidgets } = await import('../composables/useLinkedApps')
      const { useSites } = await import('../composables/useSites')
      await syncWeatherWidgets()
      expect(sync).toHaveBeenLastCalledWith({}, {}, [])

      await useSites().refreshSite('monet.example.org')
      await Promise.resolve()
      expect(sync).toHaveBeenLastCalledWith({}, { 'monet.example.org': 'MONET' }, [{ url: 'https://weather.monet.example.org/', label: 'MONET' }])
    } finally {
      vi.doUnmock('@/native/weatherWidget')
      vi.doUnmock('../utils/siteInfo')
    }
  })
})

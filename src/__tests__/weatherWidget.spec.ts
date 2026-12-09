import { describe, it, expect, beforeEach, vi } from 'vitest'

const platform = { value: 'web' }
const setInstances = vi.fn(async (_: unknown) => {})

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => platform.value },
  registerPlugin: () => ({ setInstances }),
}))

const { normalizeInstanceUrl, weatherInstances, syncWeatherInstances } = await import('../native/weatherWidget')

beforeEach(() => {
  platform.value = 'web'
  setInstances.mockClear()
})

describe('normalizeInstanceUrl', () => {
  it('drops trailing slashes and lowercases the host', () => {
    expect(normalizeInstanceUrl('https://Weather.Example.org/')).toBe('https://weather.example.org')
    expect(normalizeInstanceUrl('https://example.org/weather//')).toBe('https://example.org/weather')
  })

  it('keeps a port', () => {
    expect(normalizeInstanceUrl('http://weather.iagvtsrv:8000/')).toBe('http://weather.iagvtsrv:8000')
  })
})

describe('weatherInstances', () => {
  it('collects weather links across accounts, deduped by URL, first label wins', () => {
    const list = weatherInstances({
      'a@x': [
        { label: 'MONET/S', url: 'https://weather.monet.saao.ac.za', kind: 'weather' },
        { label: 'Portal', url: 'https://observe.x', kind: 'other' },
      ],
      'b@y': [
        { label: 'Other name', url: 'https://weather.monet.saao.ac.za/', kind: 'weather' },
        { label: 'IAG 50cm', url: 'https://weather.iag50srv.astro.physik.uni-goettingen.de', kind: 'weather' },
        { label: 'no kind', url: 'https://weather.z' },
      ],
    })
    expect(list).toEqual([
      { url: 'https://weather.monet.saao.ac.za', label: 'MONET/S' },
      { url: 'https://weather.iag50srv.astro.physik.uni-goettingen.de', label: 'IAG 50cm' },
    ])
  })
})

describe('weatherInstances with site files', () => {
  const site = [
    { url: 'https://weather.monet.saao.ac.za/', label: 'MONET South' },
    { url: 'https://weather.iagvtsrv.astro.physik.uni-goettingen.de/', label: 'IAGVT' },
  ]

  it('lists the site file instances when no account has a link', () => {
    expect(weatherInstances({}, {}, site)).toEqual([
      { url: 'https://weather.monet.saao.ac.za', label: 'MONET South' },
      { url: 'https://weather.iagvtsrv.astro.physik.uni-goettingen.de', label: 'IAGVT' },
    ])
  })

  it('keeps the label of a link, also when the same instance comes from a site file', () => {
    const store = { 'a@x': [{ label: 'My MONET', url: 'https://weather.monet.saao.ac.za', kind: 'weather' as const }] }
    expect(weatherInstances(store, {}, site)).toEqual([
      { url: 'https://weather.monet.saao.ac.za', label: 'My MONET' },
      { url: 'https://weather.iagvtsrv.astro.physik.uni-goettingen.de', label: 'IAGVT' },
    ])
  })

  it('lists an instance once when two site files name it', () => {
    expect(weatherInstances({}, {}, [...site, ...site])).toHaveLength(2)
  })
})

describe('weatherInstances labels', () => {
  const store = {
    'admin@monet.saao.ac.za': [{ label: 'Weather', url: 'https://weather.monet.saao.ac.za', kind: 'weather' as const }],
    'husser@iag50srv': [{ label: 'My label', url: 'https://weather.iag50srv', kind: 'weather' as const }],
    'x@nolabel': [{ label: 'Weather', url: 'https://weather.nolabel', kind: 'weather' as const }],
  }

  it('uses the connection name for links still labelled "Weather"', () => {
    const labels = { 'admin@monet.saao.ac.za': 'MONET/S', 'husser@iag50srv': 'IAG 50cm' }
    expect(weatherInstances(store, labels).map((i) => i.label)).toEqual(['MONET/S', 'My label', 'Weather'])
  })
})

describe('syncWeatherInstances', () => {
  const store = { 'a@x': [{ label: 'W', url: 'https://weather.x/', kind: 'weather' as const }] }

  it('does nothing off Android', async () => {
    await syncWeatherInstances(store)
    expect(setInstances).not.toHaveBeenCalled()
  })

  it('hands the instance list to the native plugin on Android', async () => {
    platform.value = 'android'
    await syncWeatherInstances(store)
    expect(setInstances).toHaveBeenCalledWith({ instances: [{ url: 'https://weather.x', label: 'W' }] })
  })

  it('swallows plugin failures', async () => {
    platform.value = 'android'
    setInstances.mockRejectedValueOnce(new Error('boom'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(syncWeatherInstances(store)).resolves.toBeUndefined()
    warn.mockRestore()
  })
})

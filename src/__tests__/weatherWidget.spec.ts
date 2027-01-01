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
  it('lists an instance once when two site files name it, the first label wins', () => {
    expect(
      weatherInstances([
        { url: 'https://weather.monet.saao.ac.za/', label: 'MONET South' },
        { url: 'https://weather.iagvtsrv.astro.physik.uni-goettingen.de/', label: 'IAGVT' },
        { url: 'https://weather.monet.saao.ac.za', label: 'Other name' },
      ]),
    ).toEqual([
      { url: 'https://weather.monet.saao.ac.za', label: 'MONET South' },
      { url: 'https://weather.iagvtsrv.astro.physik.uni-goettingen.de', label: 'IAGVT' },
    ])
  })
})

describe('syncWeatherInstances', () => {
  const list = [{ label: 'W', url: 'https://weather.x/' }]

  it('does nothing off Android', async () => {
    await syncWeatherInstances(list)
    expect(setInstances).not.toHaveBeenCalled()
  })

  it('hands the instance list to the native plugin on Android', async () => {
    platform.value = 'android'
    await syncWeatherInstances(list)
    expect(setInstances).toHaveBeenCalledWith({ instances: [{ url: 'https://weather.x', label: 'W' }] })
  })

  it('swallows plugin failures', async () => {
    platform.value = 'android'
    setInstances.mockRejectedValueOnce(new Error('boom'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(syncWeatherInstances(list)).resolves.toBeUndefined()
    warn.mockRestore()
  })
})

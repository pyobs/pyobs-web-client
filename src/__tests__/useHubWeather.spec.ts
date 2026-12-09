import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref } from 'vue'

const call = vi.fn()
const fetchWeather = vi.fn()
const status = ref('signedIn')
const DOMAIN = 'iag50srv.astro.physik.uni-goettingen.de'
const WEATHER = `https://weather.${DOMAIN}/api/`
let services: { type: string; url: string; api?: string }[] = []

vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async () => ({ remove: async () => {} })) } }))
vi.mock('@/composables/useKeycloak', () => ({ useKeycloak: () => ({ status }) }))
vi.mock('@/composables/useSites', () => ({
  useSites: () => ({ getSite: () => ({ site: { services } }), ensureSite: async () => {} }),
}))
vi.mock('@/features/admin/useAdminSite', () => ({
  adminApi: () => `https://admin.${DOMAIN}/api/`,
  checkAdmin: vi.fn(async () => {}),
}))
vi.mock('@/features/admin/api', async (original) => ({ ...(await original<typeof import('../features/admin/api')>()), call }))
vi.mock('@/features/hub/weatherApi', async (original) => ({
  ...(await original<typeof import('../features/hub/weatherApi')>()),
  fetchWeather,
}))

const { createSiteCard, resetSiteCards, HUB_POLL_MS } = await import('../features/hub/useHub')
const { loadHubCache } = await import('../features/hub/hubCache')

const T0 = Date.parse('2026-12-09T20:00:00Z')
const admin = { type: 'admin', url: `https://admin.${DOMAIN}/`, api: `https://admin.${DOMAIN}/api/` }
const weatherService = { type: 'weather', url: `https://weather.${DOMAIN}/`, api: WEATHER }
const reading = (good: boolean | null, bad: string[] = []) => ({ ok: true as const, value: { good, bad, time: T0 - 60_000 } })

describe('hub card, weather part', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    localStorage.clear()
    resetSiteCards()
    call.mockReset()
    fetchWeather.mockReset()
    status.value = 'signedIn'
    services = [admin, weatherService]
    call.mockImplementation(async (url: string) =>
      url.includes('app/me')
        ? { ok: true, value: { username: 't', hosts: [{ name: 'h', label: 'H' }] } }
        : { ok: true, value: [{ name: 'cam', status: 'running', stats: null, restarting: false, remarks: '', restartError: '' }] },
    )
  })
  afterEach(() => vi.useRealTimers())

  it('reads the weather API of the site file and caches the answer', async () => {
    fetchWeather.mockResolvedValue(reading(false, ['wind']))
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchWeather).toHaveBeenCalledWith(WEATHER)
    expect(card.hasWeather.value).toBe(true)
    expect(card.weather.value).toMatchObject({ good: false, bad: ['wind'], at: T0 })
    expect(card.weatherError.value).toBeNull()
    expect(loadHubCache()[DOMAIN]?.weather).toMatchObject({ good: false, bad: ['wind'] })
    card.release()
  })

  it('uses <url>api/ when the site file names no api for the weather service', async () => {
    services = [admin, { type: 'weather', url: `https://weather.${DOMAIN}/` }]
    fetchWeather.mockResolvedValue(reading(true))
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.hasWeather.value).toBe(true)
    expect(fetchWeather).toHaveBeenCalledWith(WEATHER)
    card.release()
  })

  it('also when the url has no trailing slash', async () => {
    services = [admin, { type: 'weather', url: `https://weather.${DOMAIN}` }]
    fetchWeather.mockResolvedValue(reading(true))
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchWeather).toHaveBeenCalledWith(WEATHER)
    card.release()
  })

  it('does not ask a site without a weather service', async () => {
    services = [admin]
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.hasWeather.value).toBe(false)
    expect(fetchWeather).not.toHaveBeenCalled()
    card.release()
  })

  it('keeps the last answer when the API stops answering, and says so', async () => {
    fetchWeather.mockResolvedValueOnce(reading(true))
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    fetchWeather.mockResolvedValue({ ok: false, error: 'timeout' })
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS)
    expect(card.weather.value).toMatchObject({ good: true, at: T0 })
    expect(card.weatherError.value).toBe('timeout')
    // a weather API that fails does not hurt the module counts
    expect(card.counts.value?.running).toBe(1)
    expect(card.error.value).toBeNull()
    card.release()
  })

  it('a throwing weather fetch only sets the error', async () => {
    fetchWeather.mockRejectedValue(new Error('boom'))
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.weatherError.value).toBe('unavailable')
    expect(card.counts.value?.running).toBe(1)
    card.release()
  })
})

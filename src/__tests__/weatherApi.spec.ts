import { describe, it, expect, beforeEach, vi } from 'vitest'

const publicFetch = vi.fn()
vi.mock('@/utils/publicFetch', () => ({ publicFetch }))

const api = await import('../features/hub/weatherApi')

const API = 'https://weather.iag50srv.astro.physik.uni-goettingen.de/api/'
const body = (extra: Record<string, unknown> = {}) => ({
  time: '2026-12-09T20:00:00Z',
  good: true,
  sensors: { temp: { good: true, value: 3.1 }, wind: { good: true, value: 4 }, rain: { good: null, value: null } },
  ...extra,
})
const ok = (data: unknown, status = 200) => ({ status, data, available: typeof data === 'object' && data !== null })

describe('parseWeather', () => {
  it('reads good, the time, and no bad sensors', () => {
    expect(api.parseWeather(body())).toEqual({ good: true, bad: [], time: Date.parse('2026-12-09T20:00:00Z') })
  })

  it('names the sensor types that are not good', () => {
    const raw = body({ good: false, sensors: { temp: { good: true }, wind: { good: false }, humid: { good: false } } })
    expect(api.parseWeather(raw)).toMatchObject({ good: false, bad: ['wind', 'humid'] })
  })

  it('says nothing when no sensor has a verdict, although `good` is true then', () => {
    expect(api.parseWeather(body({ sensors: { rain: { good: null }, wind: {} } }))).toMatchObject({ good: null, bad: [] })
    expect(api.parseWeather(body({ sensors: {} }))).toMatchObject({ good: null })
  })

  it('keeps a missing or bad time as null', () => {
    expect(api.parseWeather(body({ time: null }))?.time).toBeNull()
    expect(api.parseWeather(body({ time: 'soon' }))?.time).toBeNull()
  })

  it('rejects anything that is not an answer of the API', () => {
    for (const raw of [null, [], 'x', {}, body({ good: 'yes' }), body({ sensors: null })]) {
      expect(api.parseWeather(raw)).toBeNull()
    }
  })
})

describe('fetchWeather', () => {
  beforeEach(() => publicFetch.mockReset())

  it('asks current/ without a login, with a timeout', async () => {
    publicFetch.mockResolvedValue(ok(body()))
    const result = await api.fetchWeather(API)
    expect(publicFetch).toHaveBeenCalledWith(`${API}current/`, api.WEATHER_TIMEOUT_MS)
    expect(result).toMatchObject({ ok: true, value: { good: true } })
  })

  it.each([
    ['a timeout', { status: 0, data: null, available: false, timedOut: true }, 'timeout'],
    ['no answer', { status: 0, data: null, available: false }, 'unavailable'],
    ['a server error', ok({ detail: 'x' }, 500), 'server'],
    ['a not found', ok({ detail: 'x' }, 404), 'server'],
    ['an answer that does not fit', ok({ nope: 1 }), 'unavailable'],
  ])('reports %s', async (_name, response, error) => {
    publicFetch.mockResolvedValue(response)
    expect(await api.fetchWeather(API)).toEqual({ ok: false, error })
  })
})

describe('parseWeather without data', () => {
  const sensors = (extra: Record<string, unknown>) => ({ wind: { good: false, value: null }, ...extra })
  it('tells missing values from bad weather, whatever the sun does', () => {
    expect(api.parseWeather(body({ good: false, sensors: sensors({}) }))?.noData).toBe(true)
    expect(api.parseWeather(body({ good: false, sensors: sensors({ sunalt: { good: false, value: 20 } }) }))?.noData).toBe(true)
    expect(api.parseWeather(body({ good: false, sensors: sensors({ rain: { good: false, value: 1 } }) }))?.noData).toBeUndefined()
    expect(api.parseWeather(body({ good: false, sensors: { sunalt: { good: false, value: 20 } } }))?.noData).toBeUndefined()
  })
})

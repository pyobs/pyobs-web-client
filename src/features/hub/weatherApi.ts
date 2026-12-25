import { publicFetch } from '@/utils/publicFetch'

// The part of the pyobs-weather REST API the hub reads: `api/current/`, which needs no login. It says
// whether the weather is good overall and, per sensor type, whether that one is good. Only the fields
// used are checked. (pyobs-weather `api/views.py`, `current`; it sends `good` as the AND of all sensors
// that have a verdict.)

export type WeatherReading = {
  // null: no sensor has a verdict (yet)
  good: boolean | null
  // The sensor types that are not good, e.g. "wind".
  bad: string[]
  // They are bad only because they have no value (apart from the sun, which has nothing to do with the weather).
  noData?: true
  // When the weather station last reported (ms), null if the answer has no time.
  time: number | null
}

export const WEATHER_TIMEOUT_MS = 5_000

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseWeather(raw: unknown): WeatherReading | null {
  if (!isObject(raw) || !isObject(raw.sensors) || typeof raw.good !== 'boolean') return null
  const verdicts = Object.entries(raw.sensors).flatMap(([code, s]) =>
    isObject(s) && typeof s.good === 'boolean' ? [{ code, good: s.good, empty: s.value === null }] : [],
  )
  const bad = verdicts.filter((v) => !v.good).map((v) => v.code)
  const counting = verdicts.filter((v) => !v.good && v.code !== 'sunalt')
  const ms = typeof raw.time === 'string' ? Date.parse(raw.time) : NaN
  return {
    // `good` stays true when no sensor has a verdict, which says nothing.
    good: verdicts.length === 0 ? null : raw.good && bad.length === 0,
    bad,
    ...(counting.length > 0 && counting.every((v) => v.empty) ? { noData: true as const } : {}),
    time: Number.isFinite(ms) ? ms : null,
  }
}

export type WeatherError = 'unavailable' | 'timeout' | 'server'
export type WeatherResult = { ok: true; value: WeatherReading } | { ok: false; error: WeatherError }

export async function fetchWeather(api: string): Promise<WeatherResult> {
  const response = await publicFetch(`${api}current/`, WEATHER_TIMEOUT_MS)
  if (response.timedOut) return { ok: false, error: 'timeout' }
  if (!response.available) return { ok: false, error: 'unavailable' }
  if (response.status < 200 || response.status >= 300) return { ok: false, error: 'server' }
  const value = parseWeather(response.data)
  return value === null ? { ok: false, error: 'unavailable' } : { ok: true, value }
}

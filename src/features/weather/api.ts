import { publicFetch } from '@/utils/publicFetch'
import type { SiteInfo } from '@/utils/siteInfo'

// The part of the pyobs-weather REST API (2.5.0, `api/views.py`) that the weather page reads. It needs no login, and no
// token ever goes there. A sensor or station that doesn't fit is left out, the rest is used. Times in ms.

export const TIMEOUT_MS = 10_000

export type SensorType = { code: string; name: string; unit: string }
export type Config = { values: SensorType[]; plots: SensorType[] }
export type Current = {
  good: boolean
  // Nobody has evaluated the sensors for a while: the verdict says nothing.
  stale: boolean
  evaluatedAt: number | null
  // Per sensor type: the verdict of all stations together, and the average.
  sensors: Record<string, { good: boolean | null; value: number | null }>
}
// Where a value counts as bad ("danger"), and where the last verdict stays ("warning").
export type Limit = { type: 'danger' | 'warning'; min: number | null; max: number | null }
export type StationSensor = SensorType & { station: string; stationName: string; value: number | null; good: boolean | null; limits: Limit[] }
export type Point = { time: number; value: number }
export type StationHistory = { code: string; name: string; color: string; points: Point[] }
export type Verdicts = { changes: { time: number; good: boolean }[]; sun: Point[] }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isObject) : [])
const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const bool = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null)
// The API is all UTC, but not every time says so.
export function utc(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const ms = Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(value) ? value : `${value}Z`)
  return Number.isFinite(ms) ? ms : null
}

const types = (value: unknown): SensorType[] =>
  list(value).flatMap((t) => (text(t.code) ? [{ code: text(t.code), name: text(t.name) || text(t.code), unit: text(t.unit) }] : []))

export function parseConfig(raw: unknown): Config | null {
  return isObject(raw) && Array.isArray(raw.value_types) && Array.isArray(raw.plot_types) ? { values: types(raw.value_types), plots: types(raw.plot_types) } : null
}

export function parseCurrent(raw: unknown): Current | null {
  if (!isObject(raw) || !isObject(raw.sensors) || typeof raw.good !== 'boolean') return null
  const sensors: Current['sensors'] = {}
  for (const [code, s] of Object.entries(raw.sensors)) if (isObject(s)) sensors[code] = { good: bool(s.good), value: num(s.value) }
  return { good: raw.good, stale: raw.stale === true, evaluatedAt: utc(raw.evaluated_at), sensors }
}

const limits = (value: unknown): Limit[] =>
  list(value).flatMap((l) => (l.type === 'danger' || l.type === 'warning' ? [{ type: l.type, min: num(l.min), max: num(l.max) }] : []))

export function parseSensors(raw: unknown): StationSensor[] | null {
  if (!Array.isArray(raw)) return null
  return list(raw).flatMap((s) =>
    text(s.type_code) && text(s.station_code)
      ? [
          {
            code: text(s.type_code),
            name: text(s.type_name) || text(s.type_code),
            unit: text(s.unit),
            station: text(s.station_code),
            stationName: text(s.station_name) || text(s.station_code),
            value: num(s.value),
            good: bool(s.good),
            limits: limits(s.limits),
          },
        ]
      : [],
  )
}

const points = (value: unknown): Point[] =>
  list(value)
    .flatMap((p) => {
      const time = utc(p.time)
      const v = num(p.value)
      return time === null || v === null ? [] : [{ time, value: v }]
    })
    .sort((a, b) => a.time - b.time)

export function parseHistory(raw: unknown): StationHistory[] | null {
  if (!isObject(raw) || !Array.isArray(raw.stations)) return null
  return list(raw.stations).flatMap((s) =>
    text(s.code) ? [{ code: text(s.code), name: text(s.name) || text(s.code), color: text(s.color), points: points(s.data) }] : [],
  )
}

export function parseVerdicts(raw: unknown): Verdicts | null {
  if (!isObject(raw) || !Array.isArray(raw.changes)) return null
  const changes = list(raw.changes)
    .flatMap((c) => {
      const time = utc(c.time)
      return time === null || typeof c.good !== 'boolean' ? [] : [{ time, good: c.good }]
    })
    .sort((a, b) => a.time - b.time)
  const times = isObject(raw.sun) && Array.isArray(raw.sun.time) ? raw.sun.time : []
  const alts = isObject(raw.sun) && Array.isArray(raw.sun.alt) ? raw.sun.alt : []
  return { changes, sun: points(times.map((time: unknown, i: number) => ({ time, value: alts[i] }))) }
}

// Without an `api` in the site file it is `<url>api/`, where pyobs-weather has it.
export function weatherApiOf(site: SiteInfo | undefined): string | null {
  const service = site?.services.find((s) => s.type === 'weather')
  if (!service) return null
  return `${(service.api ?? `${service.url.replace(/\/+$/, '')}/api`).replace(/\/+$/, '')}/`
}

// Null: no usable answer.
async function get<T>(url: string, parse: (raw: unknown) => T | null): Promise<T | null> {
  const response = await publicFetch(url, TIMEOUT_MS)
  return response.available && response.status >= 200 && response.status < 300 ? parse(response.data) : null
}

export const fetchConfig = (api: string) => get(`${api}config/`, parseConfig)
export const fetchCurrent = (api: string) => get(`${api}current/`, parseCurrent)
export const fetchSensors = (api: string) => get(`${api}sensors/`, parseSensors)
export const fetchVerdicts = (api: string) => get(`${api}history/goodweather/`, parseVerdicts)
export function fetchHistory(api: string, code: string, start: number, end: number) {
  const iso = (ms: number): string => `${new Date(ms).toISOString().slice(0, 19)}Z`
  return get(`${api}history/${encodeURIComponent(code)}/?${new URLSearchParams({ start: iso(start), end: iso(end) })}`, parseHistory)
}

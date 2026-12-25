import { airmassTicks, hourTicks, monthName, monthTicks, type ChartSpec, type Tick } from '@/utils/chart'

// The visibility of a position (`observability/?ra=&dec=`, degrees): elevation of the target and the moon through the
// next night, and the elevation in the middle of the dark time through the year. Parsing and the chart specs.

export type Night = {
  times: number[]
  elevation: number[]
  moonElevation: number[]
  moonDistance: number[]
  darkFrom: number
  darkTo: number
}
export type Year = { dates: number[]; elevation: (number | null)[] }
export type Visibility = { night: Night; year: Year }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const numbers = (v: unknown): number[] | null => (Array.isArray(v) && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (v as number[]) : null)
// A time the portal wrote without a zone is UTC.
export const utc = (text: unknown): number => (typeof text === 'string' ? Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(text) ? text : `${text}Z`) : NaN)

export function parseVisibility(raw: unknown): Visibility | null {
  if (!isObject(raw) || !isObject(raw.night) || !isObject(raw.year)) return null
  const n = raw.night
  const y = raw.year
  if (!Array.isArray(n.times_utc)) return null
  const times = (n.times_utc as unknown[]).map(utc)
  const elevation = numbers(n.elevation_deg)
  const moonElevation = numbers(n.moon_elevation_deg)
  const moonDistance = numbers(n.moon_distance_deg)
  const darkFrom = utc(n.twilight_evening_utc)
  const darkTo = utc(n.twilight_morning_utc)
  if (!elevation || !moonElevation || !moonDistance || times.length < 2 || times.some((t) => !Number.isFinite(t))) return null
  if (![elevation, moonElevation, moonDistance].every((a) => a.length === times.length) || !Number.isFinite(darkFrom) || !Number.isFinite(darkTo)) return null
  if (!Array.isArray(y.dates) || !Array.isArray(y.elevation_deg) || y.dates.length < 2 || y.dates.length !== y.elevation_deg.length) return null
  const dates = (y.dates as unknown[]).map((d) => (typeof d === 'string' ? Date.parse(`${d}T00:00:00Z`) : NaN))
  const yearElevation = (y.elevation_deg as unknown[]).map((v) => (v === null ? null : typeof v === 'number' && Number.isFinite(v) ? v : NaN))
  if (dates.some((d) => !Number.isFinite(d)) || yearElevation.some((v) => v !== null && Number.isNaN(v))) return null
  return { night: { times, elevation, moonElevation, moonDistance, darkFrom, darkTo }, year: { dates, elevation: yearElevation as (number | null)[] } }
}

const BLUE = '#4da6ff'
const GOLD = '#f0c060'
const GREEN = '#66d9a0'
const DARK = 'rgba(10,30,80,0.55)'
const NOW = 'rgba(255,255,255,0.45)'
const ELEVATION_TICKS: Tick[] = [0, 20, 40, 60, 80].map((v) => ({ v, label: `${v}°` }))
const AIRMASS_TICKS = airmassTicks([20, 40, 60, 80])

const hhmm = (ms: number): string => new Date(ms).toISOString().slice(11, 16)

// The night: the shaded part is the astronomical dark. `now` is a line when it falls in the night.
export function nightSpec(night: Night, now: number, maxTicks = 6): ChartSpec {
  const first = night.times[0] as number
  const last = night.times[night.times.length - 1] as number
  return {
    xDomain: [first, last],
    xTicks: hourTicks(first, last, maxTicks),
    yDomain: [0, 90],
    yTicks: ELEVATION_TICKS,
    rightTicks: AIRMASS_TICKS,
    series: [
      { name: 'Elevation', color: BLUE, x: night.times, y: night.elevation, unit: '°' },
      { name: 'Moon elevation', color: GOLD, x: night.times, y: night.moonElevation, dash: '5 4', width: 1.5, unit: '°' },
      { name: 'Moon distance', color: GOLD, x: night.times, y: night.moonDistance, drawn: false, unit: '°', digits: 0 },
    ],
    bands: [{ x0: night.darkFrom, x1: night.darkTo, fill: DARK }],
    marks: [{ x: now, color: NOW }],
    formatX: (x) => `${hhmm(x)} UTC`,
  }
}

// The year: one point per month, a gap where the target never gets above the horizon in the dark.
export function yearSpec(year: Year, now: number, narrow: boolean): ChartSpec {
  const y = new Date(year.dates[0] as number).getUTCFullYear()
  return {
    xDomain: [Date.UTC(y, 0, 1), Date.UTC(y, 11, 31)],
    xTicks: monthTicks(y, narrow),
    yDomain: [0, 90],
    yTicks: ELEVATION_TICKS,
    rightTicks: AIRMASS_TICKS,
    series: [{ name: 'Elevation at mid-night', color: GREEN, x: year.dates, y: year.elevation, unit: '°' }],
    bands: [],
    marks: [{ x: now, color: NOW }],
    formatX: (x) => `${new Date(x).getUTCDate()} ${monthName(new Date(x).getUTCMonth())}`,
  }
}

// Where a target is, when it says so in degrees (a sidereal target does, a dynamic or solar one does not).
export function positionOf(target: Record<string, unknown> | null | undefined): { ra: number; dec: number } | null {
  if (!target) return null
  const { ra, dec } = target
  return typeof ra === 'number' && typeof dec === 'number' && Number.isFinite(ra) && Number.isFinite(dec) ? { ra, dec } : null
}

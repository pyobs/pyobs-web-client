import { hourTicks, type Band, type ChartSpec, type Tick, type YBand } from '@/utils/chart'
import type { Config, Current, Limit, Point, SensorType, StationHistory, StationSensor, Verdicts } from './api'

// What the weather page says and draws, worked out from the answers of pyobs-weather. Pure functions.
// See specs/plans/2026-12-25-site-weather-in-app.md.

const HOUR = 3_600_000
const STEP = 5 * 60_000

const number = (value: number): string => String(Number(value.toFixed(2)))
const withUnit = (value: string, unit: string): string => (unit === '°' ? `${value}°` : unit ? `${value} ${unit}` : value)

const danger = (limits: Limit[]): Limit | undefined => limits.find((l) => l.type === 'danger')

// Yes or no (rain), told by its limit: half of the range from 0 to 1.
export const isYesNo = (limits: Limit[]): boolean => {
  const d = danger(limits)
  return d !== undefined && ((d.min === 0.5 && d.max === 1) || (d.min === 0 && d.max === 0.5))
}

// The limits that can be shown. A single open range is a "Switch", and pyobs-weather 2.5.0 reports that one the wrong
// way round (bad below 0° for the sun, although it is good then), so it is left out.
export function usableLimits(limits: Limit[]): Limit[] {
  const d = danger(limits)
  if (!d) return []
  const open = d.min === null || d.max === null
  return open && !limits.some((l) => l.type === 'warning') ? [] : limits
}

// "bad above 45, good below 35": between the two the last verdict stays.
export function limitText(all: Limit[]): string {
  const limits = usableLimits(all)
  const d = danger(limits)
  if (!d) return ''
  if (isYesNo(limits)) return d.min === 0.5 ? 'bad if yes' : 'bad if no'
  const w = limits.find((l) => l.type === 'warning')
  if (d.min !== null && d.max === null) return `bad above ${number(d.min)}${w && w.min !== null ? `, good below ${number(w.min)}` : ''}`
  if (d.max !== null && d.min === null) return `bad below ${number(d.max)}${w && w.max !== null ? `, good above ${number(w.max)}` : ''}`
  return d.min !== null && d.max !== null ? `bad from ${number(d.min)} to ${number(d.max)}` : ''
}

export function valueText(value: number | null, unit: string, limits: Limit[]): string {
  if (value === null) return 'no data'
  if (isYesNo(limits)) return value === 0 ? 'no' : value === 1 ? 'yes' : value.toFixed(1)
  return withUnit(value.toFixed(1), unit)
}

const rowsOf = (sensors: StationSensor[], code: string): StationSensor[] => sensors.filter((s) => s.code === code)

// The limits that decide about a type: those of the stations with a verdict. Null if they differ from station to station.
export function decidingLimits(sensors: StationSensor[], code: string): Limit[] | null {
  const sets = rowsOf(sensors, code)
    .filter((s) => s.good !== null)
    .map((s) => usableLimits(s.limits))
    .filter((l) => l.length > 0)
  const first = sets[0]
  if (!first) return []
  return sets.every((l) => JSON.stringify(l) === JSON.stringify(first)) ? first : null
}

export type Tone = 'good' | 'bad' | 'none'
export const toneOf = (good: boolean | null, value: number | null): Tone => (value === null || good === null ? 'none' : good ? 'good' : 'bad')

export type ValueRow = SensorType & { text: string; limit: string; tone: Tone; stations: { name: string; text: string; limit: string; tone: Tone }[] }

// Types with a limit first, otherwise in the site's own order.
function limitsFirst(types: SensorType[], sensors: StationSensor[]): SensorType[] {
  const has = (t: SensorType): boolean => rowsOf(sensors, t.code).some((s) => s.good !== null)
  return [...types.filter(has), ...types.filter((t) => !has(t))]
}

export function typesOf(config: Config | null, sensors: StationSensor[], which: 'values' | 'plots'): SensorType[] {
  const known = config?.[which]
  if (known) return limitsFirst(known, sensors)
  const seen = new Map(sensors.map((s) => [s.code, { code: s.code, name: s.name, unit: s.unit }]))
  return limitsFirst([...seen.values()], sensors)
}

export function valueRows(config: Config | null, current: Current | null, sensors: StationSensor[]): ValueRow[] {
  return typesOf(config, sensors, 'values').map((t) => {
    const rows = rowsOf(sensors, t.code)
    const limits = decidingLimits(sensors, t.code)
    const now = current?.sensors[t.code] ?? { good: null, value: null }
    return {
      ...t,
      text: valueText(now.value, t.unit, limits ?? rows[0]?.limits ?? []),
      limit: limits === null ? 'limits differ by station' : limitText(limits),
      tone: toneOf(now.good, now.value),
      stations: rows.map((s) => ({
        name: s.stationName,
        text: valueText(s.value, s.unit, s.limits),
        limit: s.good === null ? '' : limitText(s.limits),
        tone: toneOf(s.good, s.value),
      })),
    }
  })
}

export type Verdict = { kind: 'good' | 'bad' | 'noData' | 'unknown'; title: string; reasons: string[]; since: number | null }

// Bad because of what was measured, or only because nothing was measured, is not the same.
export function verdictOf(current: Current, sensors: StationSensor[], config: Config | null, verdicts: Verdicts | null): Verdict {
  const last = verdicts?.changes[verdicts.changes.length - 1]
  const since = last && last.good === current.good ? last.time : null
  if (current.stale) {
    const at = current.evaluatedAt === null ? '' : ` since ${dateText(current.evaluatedAt)}`
    return { kind: 'noData', title: 'No verdict', reasons: [`Not evaluated${at}, counts as bad`], since: null }
  }
  const entries = Object.entries(current.sensors)
  if (entries.every(([, s]) => s.good === null)) return { kind: 'unknown', title: 'No verdict', reasons: [], since: null }
  if (current.good) return { kind: 'good', title: 'Good', reasons: [], since }

  const names = new Map([...sensors, ...(config?.values ?? [])].map((t) => [t.code, t.name]))
  const measured: string[] = []
  const missing: string[] = []
  const silent = new Set<string>()
  for (const [code, s] of entries) {
    if (s.good !== false) continue
    const bad = rowsOf(sensors, code).filter((r) => r.good === false)
    const name = names.get(code) ?? code
    if (bad.length ? bad.every((r) => r.value === null) : s.value === null) {
      missing.push(name)
      bad.forEach((r) => silent.add(r.stationName))
    } else {
      // Too high for a night telescope, too low for a solar one: the altitude is right for both.
      const sun = bad.find((r) => r.value !== null)?.value ?? s.value
      measured.push(code === 'sunalt' && sun !== null ? `Sun at ${Math.round(sun)}°`.replace('-', '\u2212') : name)
    }
  }
  const reasons: string[] = []
  if (measured.length) reasons.push(measured.join(', '))
  if (missing.length) reasons.push(`No data, counts as bad: ${missing.join(', ')}${silent.size ? ` (${[...silent].join(', ')})` : ''}`)
  return measured.length || !missing.length ? { kind: 'bad', title: 'Bad', reasons, since } : { kind: 'noData', title: 'No data', reasons, since }
}

const two = (n: number): string => String(n).padStart(2, '0')
export const timeText = (ms: number): string => `${two(new Date(ms).getUTCHours())}:${two(new Date(ms).getUTCMinutes())}`
// With the day when it is not within the last 24 hours.
export function dateText(ms: number, now = Date.now()): string {
  const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(ms)
  return `${now - ms < 24 * HOUR ? '' : `${day} `}${timeText(ms)} UT`
}

// The new part of a history added to what is there: no point twice, none older than `from`.
export function mergeHistory(old: StationHistory[], add: StationHistory[], from: number): StationHistory[] {
  const added = new Map(add.map((s) => [s.code, s]))
  const all = [...add, ...old.filter((s) => !added.has(s.code))]
  return all.map((s) => {
    const before = added.has(s.code) ? (old.find((o) => o.code === s.code)?.points ?? []) : []
    const byTime = new Map([...before, ...s.points].map((p) => [p.time, p]))
    return { ...s, points: [...byTime.values()].filter((p) => p.time >= from).sort((a, b) => a.time - b.time) }
  })
}
export const newestOf = (history: StationHistory[]): number | null => {
  const last = history.flatMap((s) => s.points.slice(-1).map((p) => p.time))
  return last.length ? Math.max(...last) : null
}

// From and to of every stretch where the line is below 0 (the sun: night).
export function nights(sun: Point[]): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []
  for (let i = 0; i + 1 < sun.length; i++) {
    const a = sun[i] as Point
    const b = sun[i + 1] as Point
    if (a.value >= 0 && b.value >= 0) continue
    const cross = a.time + ((0 - a.value) / (b.value - a.value)) * (b.time - a.time)
    const from = a.value < 0 ? a.time : cross
    const to = b.value < 0 ? b.time : cross
    const last = out[out.length - 1]
    if (last && last.to === from) last.to = to
    else out.push({ from, to })
  }
  return out
}

// Good and bad between two times. Before the first change it was the other way round.
export function verdictSpans(verdicts: Verdicts, from: number, to: number): { from: number; to: number; good: boolean }[] {
  const { changes } = verdicts
  if (!changes.length) return []
  const out: { from: number; to: number; good: boolean }[] = []
  const add = (a: number, b: number, good: boolean): void => {
    const start = Math.max(a, from)
    const end = Math.min(b, to)
    if (end > start) out.push({ from: start, to: end, good })
  }
  const first = changes[0] as { time: number; good: boolean }
  add(-Infinity, first.time, !first.good)
  changes.forEach((c, i) => add(c.time, changes[i + 1]?.time ?? Infinity, c.good))
  return out
}

const COLORS = ['#4dabf7', '#ffa94d', '#69db7c', '#da77f2', '#ffd43b']

// The station's colour, lightened until it can be seen on the dark page. Anything that is no plain colour is replaced.
export function lineColor(color: string, index: number): string {
  const m = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*[\d.]+\s*)?\)$/.exec(color)
  const h = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color)
  let rgb = m ? m.slice(1).map(Number) : h ? h.slice(1).map((c) => parseInt(c, 16)) : null
  if (!rgb || rgb.some((c) => c > 255)) return COLORS[index % COLORS.length] as string
  const light = ([r, g, b]: number[]): number => 0.299 * (r ?? 0) + 0.587 * (g ?? 0) + 0.114 * (b ?? 0)
  while (light(rgb) < 120) rgb = rgb.map((c) => Math.ceil(c + (255 - c) * 0.15))
  return `rgb(${rgb.join(', ')})`
}

function niceTicks(low: number, high: number): Tick[] {
  const raw = (high - low) / 4
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 2, 2.5, 5].find((s) => s * power >= raw) ?? 10) * power
  const digits = Math.max(0, -Math.floor(Math.log10(step))) + (step / power === 2.5 && power <= 1 ? 1 : 0)
  const out: Tick[] = []
  for (let i = Math.ceil(low / step); i * step <= high; i++) out.push({ v: i * step, label: (i * step).toFixed(digits) })
  return out
}

// The points with a hole where nothing came for more than 15 minutes, and none held beyond the ends.
function withGaps(points: Point[]): { x: number[]; y: (number | null)[] } {
  const x: number[] = []
  const y: (number | null)[] = []
  const add = (time: number, value: number | null): void => {
    x.push(time)
    y.push(value)
  }
  points.forEach((p, i) => {
    const before = points[i - 1]
    if (!before || p.time - before.time > 3 * STEP) {
      if (before) add(before.time + STEP, null)
      add(p.time - STEP, null)
    }
    add(p.time, p.value)
  })
  const last = points[points.length - 1]
  if (last) add(last.time + STEP, null)
  return { x, y }
}

export const NIGHT_FILL = 'rgba(110, 140, 255, 0.10)'

// Null: no data in this time.
export function weatherChart(type: SensorType, history: StationHistory[], limits: Limit[], sun: Point[], from: number, to: number, narrow: boolean): ChartSpec | null {
  const series = history.map((s, i) => ({ s, i, points: s.points.filter((p) => p.time >= from && p.time <= to) })).filter((s) => s.points.length > 0)
  if (!series.length) return null
  const yesNo = isYesNo(limits)
  const direction = type.code === 'winddir'
  let yDomain: [number, number]
  let yTicks: Tick[]
  if (yesNo) {
    yDomain = [-0.05, 1.05]
    yTicks = [{ v: 0, label: 'no' }, { v: 1, label: 'yes' }]
  } else if (direction) {
    yDomain = [0, 360]
    yTicks = [0, 90, 180, 270, 360].map((v) => ({ v, label: ['N', 'E', 'S', 'W', 'N'][v / 90] as string }))
  } else {
    // Where it gets bad is always in the chart, so one sees how far away it is.
    const edges = limits.filter((l) => l.type === 'danger').flatMap((l) => [l.min, l.max]).filter((v) => v !== null)
    const all = [...series.flatMap((s) => s.points.map((p) => p.value)), ...edges]
    const low = all.reduce((a, b) => Math.min(a, b))
    const high = all.reduce((a, b) => Math.max(a, b))
    const pad = (high - low) * 0.08 || 1
    yDomain = [low - pad, high + pad]
    yTicks = niceTicks(...yDomain)
  }
  const yBands: YBand[] = limits.map((l) => ({ y0: l.min, y1: l.type === 'danger' && yesNo && l.max === 1 ? null : l.max, fill: l.type === 'danger' ? 'rgba(220, 53, 69, 0.28)' : 'rgba(255, 193, 7, 0.16)' }))
  const bands: Band[] = nights(sun).map((n) => ({ x0: n.from, x1: n.to, fill: NIGHT_FILL }))
  return {
    xDomain: [from, to],
    xTicks: hourTicks(from, to, narrow ? 5 : 9),
    yDomain,
    yTicks,
    series: series.map(({ s, i, points }) => ({
      name: s.name,
      color: lineColor(s.color, i),
      ...withGaps(points),
      width: direction ? 3 : 1.5,
      unit: yesNo || !type.unit ? '' : ` ${direction ? '°' : type.unit}`.replace(' °', '°'),
      digits: direction ? 0 : 1,
      ...(yesNo ? { step: true } : {}),
      ...(direction ? { dots: true } : {}),
    })),
    bands,
    yBands,
    marks: [],
    formatX: (x) => `${timeText(x)} UT`,
  }
}

export const PERIODS = [3, 12, 24]
const key = (domain: string): string => `pyobs_weather_period_${domain.toLowerCase()}`
export const loadPeriod = (domain: string): number => PERIODS.find((h) => String(h) === localStorage.getItem(key(domain))) ?? 24
export const savePeriod = (domain: string, hours: number): void => localStorage.setItem(key(domain), String(hours))
// With the site: see EditSiteView.vue.
export const removeWeatherPeriod = (domain: string): void => localStorage.removeItem(key(domain))

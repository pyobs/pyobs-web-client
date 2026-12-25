import { hourTicks, type Band, type ChartSpec, type Series } from '@/utils/chart'
import type { PortalTask } from './api'
import { utc } from './visibility'

// The merit plot (`merit_plot/`): for a task as it would be stored, which constraints pass and what each merit is worth
// through the next 24 hours, and the two together. Parsing, the chart spec and the body of the request. No Vue.

export type Curve<T> = { name: string; values: T[]; error: string }
export type MeritPlot = {
  times: number[]
  darkFrom: number
  darkTo: number
  constraints: Curve<boolean>[]
  merits: Curve<number>[]
  combined: number[]
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function curves<T>(raw: unknown, n: number, ok: (v: unknown) => v is T): Curve<T>[] | null {
  if (!Array.isArray(raw)) return null
  const out: Curve<T>[] = []
  for (const c of raw) {
    if (!isObject(c) || typeof c.name !== 'string' || !Array.isArray(c.values) || c.values.length !== n || !c.values.every(ok)) return null
    out.push({ name: c.name, values: c.values as T[], error: typeof c.error === 'string' ? c.error : '' })
  }
  return out
}

export function parseMeritPlot(raw: unknown): MeritPlot | null {
  if (!isObject(raw) || !Array.isArray(raw.times_utc) || raw.times_utc.length < 2) return null
  const times = (raw.times_utc as unknown[]).map(utc)
  const n = times.length
  const darkFrom = utc(raw.twilight_evening_utc)
  const darkTo = utc(raw.twilight_morning_utc)
  const constraints = curves(raw.constraints, n, (v): v is boolean => typeof v === 'boolean')
  const merits = curves(raw.merits, n, (v): v is number => typeof v === 'number' && Number.isFinite(v))
  const combined = raw.combined
  if (!constraints || !merits || times.some((t) => !Number.isFinite(t)) || !Number.isFinite(darkFrom) || !Number.isFinite(darkTo)) return null
  if (!Array.isArray(combined) || combined.length !== n || !combined.every((v) => typeof v === 'number' && Number.isFinite(v))) return null
  return { times, darkFrom, darkTo, constraints, merits, combined: combined as number[] }
}

// Where the combined value is 0 (a constraint fails or a merit is nothing): runs of samples, as bands.
export function blockedBands(times: number[], combined: number[], fill: string): Band[] {
  const bands: Band[] = []
  let from: number | null = null
  for (let i = 0; i < combined.length; i++) {
    if (combined[i] === 0 && from === null) from = times[i] as number
    if (combined[i] !== 0 && from !== null) {
      bands.push({ x0: from, x1: times[i] as number, fill })
      from = null
    }
  }
  if (from !== null) bands.push({ x0: from, x1: times[times.length - 1] as number, fill })
  return bands
}

const MERIT_COLORS = ['#66d9a0', '#f0c060', '#c084fc', '#fb923c', '#38bdf8', '#f472b6', '#a3e635', '#e879f9']
const CONSTRAINT_COLORS = ['#94a3b8', '#cbd5e1', '#64748b', '#475569']
const hhmm = (ms: number): string => new Date(ms).toISOString().slice(11, 16)
const day = (ms: number): string => new Date(ms).toISOString().slice(5, 10)

export function meritSpec(plot: MeritPlot, now: number, maxTicks = 6): ChartSpec {
  const first = plot.times[0] as number
  const last = plot.times[plot.times.length - 1] as number
  const series: Series[] = [
    ...plot.constraints.map((c, i): Series => ({
      name: c.name,
      color: CONSTRAINT_COLORS[i % CONSTRAINT_COLORS.length] as string,
      x: plot.times,
      y: c.values.map((v) => (v ? 1 : 0)),
      dash: '2 3',
      width: 1.5,
      step: true,
      digits: 0,
    })),
    ...plot.merits.map((m, i): Series => ({
      name: m.name,
      color: MERIT_COLORS[i % MERIT_COLORS.length] as string,
      x: plot.times,
      y: m.values,
      dash: '5 4',
      width: 1.5,
      digits: 4,
    })),
    { name: 'Combined', color: '#4da6ff', x: plot.times, y: plot.combined, width: 2.5, digits: 4 },
  ]
  return {
    xDomain: [first, last],
    xTicks: hourTicks(first, last, maxTicks),
    yDomain: [-0.05, 1.1],
    yTicks: [0, 0.5, 1].map((v) => ({ v, label: String(v) })),
    series,
    bands: [{ x0: plot.darkFrom, x1: plot.darkTo, fill: 'rgba(10,30,80,0.55)' }, ...blockedBands(plot.times, plot.combined, 'rgba(220,53,69,0.18)')],
    marks: [{ x: now, color: 'rgba(255,255,255,0.45)' }],
    formatX: (x) => `${day(x)} ${hhmm(x)} UTC`,
  }
}

// What a constraint or merit that could not be evaluated says, for under the chart.
export const plotWarnings = (plot: MeritPlot): string[] => [...plot.constraints, ...plot.merits].filter((c) => c.error).map((c) => `${c.name}: ${c.error}`)

// The body of the request for a stored task: what the portal's own editor sends (not the read-only fields).
export function bodyOfTask(task: PortalTask): Record<string, unknown> {
  return {
    id: task.id,
    name: task.name,
    project: task.project,
    duration: task.duration,
    priority: task.priority,
    active: task.active,
    constraints: task.constraints,
    merits: task.merits,
    target: task.target,
    script: task.script,
  }
}

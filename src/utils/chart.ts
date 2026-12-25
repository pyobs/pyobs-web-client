// A small line chart without a chart library: what to draw (`ChartSpec`) and where on a canvas of a given size
// (`layoutChart`). Pure functions, no Vue and no DOM. The component only turns the result into SVG.

export type Tick = { v: number; label: string }

export type Series = {
  name: string
  color: string
  x: number[]
  // null is a gap: the line is broken there.
  y: (number | null)[]
  dash?: string
  width?: number
  // false: not drawn, only read out when the chart is tapped (the moon's distance, say).
  drawn?: boolean
  unit?: string
  digits?: number
  // A value holds until the next one (pass or fail), instead of a slope between the points.
  step?: boolean
  // Dots instead of a line, for a value that wraps around (a direction).
  dots?: boolean
}

export type Band = { x0: number; x1: number; fill: string }
// A range of values over the whole width (a limit). An open end reaches the edge of the chart.
export type YBand = { y0: number | null; y1: number | null; fill: string }
export type Mark = { x: number; color: string }

export type ChartSpec = {
  xDomain: [number, number]
  xTicks: Tick[]
  yDomain: [number, number]
  yTicks: Tick[]
  // A second scale on the right (airmass for the elevation): `v` is in units of the left scale.
  rightTicks?: Tick[]
  series: Series[]
  bands: Band[]
  yBands?: YBand[]
  marks: Mark[]
  formatX: (x: number) => string
}

export type Margins = { left: number; right: number; top: number; bottom: number }
export const DEFAULT_MARGINS: Margins = { left: 30, right: 38, top: 8, bottom: 22 }

export type Layout = {
  width: number
  height: number
  plot: { left: number; top: number; width: number; height: number }
  lines: { name: string; color: string; dash: string | undefined; width: number; d: string; dots: boolean }[]
  bands: { x: number; width: number; fill: string }[]
  yBands: { y: number; height: number; fill: string }[]
  marks: { x: number; color: string }[]
  xTicks: { px: number; label: string }[]
  yTicks: { py: number; label: string }[]
  rightTicks: { py: number; label: string }[]
  // The data x of a pixel position on the page of the chart.
  xAt: (px: number) => number
  px: (x: number) => number
}

const round = (n: number): number => Math.round(n * 10) / 10

export function scale(domain: [number, number], range: [number, number]): (v: number) => number {
  const [d0, d1] = domain
  const [r0, r1] = range
  const span = d1 - d0
  return (v) => (span === 0 ? r0 : r0 + ((v - d0) / span) * (r1 - r0))
}

// The points of a step line: each value is held until the next x.
export function stepPoints(xs: number[], ys: (number | null)[]): { xs: number[]; ys: (number | null)[] } {
  const ox: number[] = []
  const oy: (number | null)[] = []
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i] as number
    if (i > 0) {
      ox.push(x)
      oy.push(ys[i - 1] ?? null)
    }
    ox.push(x)
    oy.push(ys[i] ?? null)
  }
  return { xs: ox, ys: oy }
}

// "M x,y L x,y ..." with a new "M" after every gap, so a missing value is not bridged.
export function linePath(xs: number[], ys: (number | null)[], sx: (x: number) => number, sy: (y: number) => number): string {
  const parts: string[] = []
  let pen = false
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i]
    const y = ys[i]
    if (x === undefined || y === undefined || y === null || !Number.isFinite(x) || !Number.isFinite(y)) {
      pen = false
      continue
    }
    parts.push(`${pen ? 'L' : 'M'}${round(sx(x))},${round(sy(y))}`)
    pen = true
  }
  return parts.join(' ')
}

// Every point on its own: a line of no length, which a round line end turns into a dot.
export function dotPath(xs: number[], ys: (number | null)[], sx: (x: number) => number, sy: (y: number) => number): string {
  return xs.flatMap((x, i) => (typeof ys[i] === 'number' ? [`M${round(sx(x))},${round(sy(ys[i] as number))}h0`] : [])).join(' ')
}

export function layoutChart(spec: ChartSpec, width: number, height: number, margins: Margins = DEFAULT_MARGINS): Layout {
  const plot = { left: margins.left, top: margins.top, width: Math.max(1, width - margins.left - margins.right), height: Math.max(1, height - margins.top - margins.bottom) }
  const sx = scale(spec.xDomain, [plot.left, plot.left + plot.width])
  const sy = scale(spec.yDomain, [plot.top + plot.height, plot.top])
  const [x0, x1] = spec.xDomain
  const inside = (x: number) => x >= x0 && x <= x1
  return {
    width,
    height,
    plot,
    lines: spec.series
      .filter((s) => s.drawn !== false)
      .map((s) => {
        const pts = s.step ? stepPoints(s.x, s.y) : { xs: s.x, ys: s.y }
        return { name: s.name, color: s.color, dash: s.dash, width: s.width ?? 2, dots: s.dots === true, d: (s.dots ? dotPath : linePath)(pts.xs, pts.ys, sx, sy) }
      }),
    bands: spec.bands.map((b) => {
      const a = sx(Math.max(x0, Math.min(x1, b.x0)))
      const z = sx(Math.max(x0, Math.min(x1, b.x1)))
      return { x: round(Math.min(a, z)), width: round(Math.abs(z - a)), fill: b.fill }
    }),
    yBands: (spec.yBands ?? []).flatMap((b) => {
      const [y0, y1] = spec.yDomain
      const low = Math.max(y0, b.y0 ?? y0)
      const high = Math.min(y1, b.y1 ?? y1)
      return high > low ? [{ y: round(sy(high)), height: round(sy(low) - sy(high)), fill: b.fill }] : []
    }),
    marks: spec.marks.filter((m) => inside(m.x)).map((m) => ({ x: round(sx(m.x)), color: m.color })),
    xTicks: spec.xTicks.filter((t) => inside(t.v)).map((t) => ({ px: round(sx(t.v)), label: t.label })),
    yTicks: spec.yTicks.map((t) => ({ py: round(sy(t.v)), label: t.label })),
    rightTicks: (spec.rightTicks ?? []).map((t) => ({ py: round(sy(t.v)), label: t.label })),
    xAt: scale([plot.left, plot.left + plot.width], spec.xDomain),
    px: sx,
  }
}

// Index of the value of a sorted list that is nearest to `x`, -1 for an empty list.
export function nearestIndex(xs: number[], x: number): number {
  if (xs.length === 0) return -1
  let lo = 0
  let hi = xs.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if ((xs[mid] as number) <= x) lo = mid
    else hi = mid
  }
  return Math.abs((xs[lo] as number) - x) <= Math.abs((xs[hi] as number) - x) ? lo : hi
}

export type Readout = { x: number; text: string; values: { name: string; color: string; text: string }[] }

// What a tap at `x` reads off: the time and every series at its nearest point (a gap reads "no value").
export function readoutAt(spec: ChartSpec, x: number): Readout | null {
  const first = spec.series[0]
  if (!first) return null
  const at = nearestIndex(first.x, x)
  if (at < 0) return null
  const snapped = first.x[at] as number
  return {
    x: snapped,
    text: spec.formatX(snapped),
    values: spec.series.map((s) => {
      const i = nearestIndex(s.x, snapped)
      const v = i >= 0 ? s.y[i] : null
      return { name: s.name, color: s.color, text: v === null || v === undefined ? 'no value' : `${v.toFixed(s.digits ?? 1)}${s.unit ?? ''}` }
    }),
  }
}

// Ticks at whole hours (UTC), every 1, 2, 3 or 6 hours, as few as fit in `max`.
export function hourTicks(start: number, end: number, max: number): Tick[] {
  const hour = 3_600_000
  const hours = (end - start) / hour
  const step = [1, 2, 3, 6, 12].find((s) => hours / s <= max) ?? 12
  const out: Tick[] = []
  for (let t = Math.ceil(start / (step * hour)) * step * hour; t <= end; t += step * hour) {
    out.push({ v: t, label: `${String(new Date(t).getUTCHours()).padStart(2, '0')}:00` })
  }
  return out
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const monthName = (m: number): string => MONTHS[m] ?? ''

// The first of every month of a year (UTC), one letter each when the chart is narrow.
export function monthTicks(year: number, narrow: boolean): Tick[] {
  return MONTHS.map((name, m) => ({ v: Date.UTC(year, m, 1), label: narrow ? name.slice(0, 1) : name }))
}

// Airmass for an elevation, as the right axis shows it.
export const airmass = (elevationDeg: number): number => 1 / Math.sin((elevationDeg * Math.PI) / 180)
export const airmassTicks = (elevations: number[]): Tick[] => elevations.map((el) => ({ v: el, label: airmass(el).toFixed(2) }))

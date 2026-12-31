import type { Band, Night } from './night'
import type { Observation } from './observations'
import type { Reservation } from './reservations'

// Where things are on the schedule's timeline, which runs down. The scale is stretched where a short observation needs
// room for its text and folded where nothing happens in daylight, so everything goes through `yOf`. No Vue.

export const PX_PER_MINUTE = 1.5
// One line of text.
export const MIN_BLOCK = 24
// From here on there is room for a second line with the times.
export const TWO_LINES = 44
export const TAP = 44
export const FOLD_AFTER_MS = 3_600_000
export const FOLD_HEIGHT = 40
// A running observation may take a little longer than planned (the same on the hub).
export const GRACE_MS = 30 * 60_000

export type Block = {
  obs: Observation
  top: number
  height: number
  twoLines: boolean
  // Side by side where they overlap: which column of how many.
  lane: number
  lanes: number
  // Reaches into the free space around a small block, never into a neighbour's.
  tapTop: number
  tapHeight: number
}
// `reserved`: the reason, if the time isn't free but reserved.
export type Fold = { top: number; height: number; from: number; to: number; reserved?: string }
// A reservation, behind the observations: a running one isn't aborted, so they can overlap. `label` is false where a fold says it.
export type ReservedBand = { reservation: Reservation; top: number; height: number; label: boolean; warmUp: { top: number; height: number } | null }
export type Timeline = {
  height: number
  blocks: Block[]
  hours: { t: number; y: number }[]
  bands: { top: number; height: number; level: Band['level'] }[]
  folds: Fold[]
  reserved: ReservedBand[]
  yOf: (t: number) => number
  timeAt: (y: number) => number
}

export const isRunning = (o: Observation, now: number): boolean => o.state === 'in_progress' && o.start <= now && now < o.end + GRACE_MS

// What the timeline shows: a pending observation whose time is over will not happen any more.
export const isShown = (o: Observation, now: number): boolean => o.state !== 'pending' || o.end > now

// `x` in the list `from` to its place in the list `to`, both ascending, straight in between.
function interpolate(from: number[], to: number[], x: number): number {
  const last = from.length - 1
  if (x <= from[0]!) return to[0]!
  if (x >= from[last]!) return to[last]!
  let lo = 0
  let hi = last
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (from[mid]! <= x) lo = mid
    else hi = mid
  }
  return to[lo]! + ((x - from[lo]!) / (from[hi]! - from[lo]!)) * (to[hi]! - to[lo]!)
}

type Span = { obs: Observation; from: number; to: number; lane: number; lanes: number }

// Observations that overlap share a group and get a column each, as few as possible.
function assignLanes(spans: Span[]): void {
  let group: Span[] = []
  let ends: number[] = []
  const close = () => group.forEach((s) => (s.lanes = ends.length))
  for (const s of spans) {
    if (group.length > 0 && ends.every((e) => e <= s.from)) {
      close()
      group = []
      ends = []
    }
    const free = ends.findIndex((e) => e <= s.from)
    s.lane = free === -1 ? ends.length : free
    ends[s.lane] = s.to
    group.push(s)
  }
  close()
}

export function layoutTimeline(observations: Observation[], night: Night, sky: Band[], now: number, reservations: Reservation[] = []): Timeline {
  const spans: Span[] = observations
    .map((obs) => {
      const end = isRunning(obs, now) ? Math.max(obs.end, now) : obs.end
      return { obs, from: Math.max(obs.start, night.start), to: Math.min(Math.max(end, obs.start + 1000), night.end), lane: 0, lanes: 1 }
    })
    .filter((s) => s.to > s.from)
    .sort((a, b) => a.from - b.from || a.obs.id - b.obs.id)
  // One that ends a few seconds into the next is no overlap worth two columns.
  spans.forEach((s, i) => {
    const next = spans[i + 1]
    if (next && next.from > s.from && s.to > next.from && s.to - next.from < 60_000) s.to = next.from
  })
  assignLanes(spans)

  // The warm-up can reach into the reservation before, it is only drawn after it.
  const reserved: { r: Reservation; warm: number; from: number; to: number }[] = []
  for (const r of [...reservations].sort((a, b) => a.start - b.start)) {
    const clip = (t: number) => Math.min(Math.max(t, night.start), night.end)
    const from = clip(r.start)
    const to = clip(r.end)
    const warm = Math.min(from, Math.max(clip(r.blockedStart), reserved.at(-1)?.to ?? night.start))
    if (to > warm) reserved.push({ r, warm, from, to })
  }

  const daylight = sky.filter((b) => b.level === 'day')
  const inNight = (t: number) => t > night.start && t < night.end
  const times = [
    ...new Set([night.start, night.end, ...spans.flatMap((s) => [s.from, s.to]), ...reserved.flatMap((r) => [r.warm, r.from, r.to]), ...daylight.flatMap((b) => [b.from, b.to]).filter(inNight)]),
  ].sort((a, b) => a - b)
  const index = new Map(times.map((t, i) => [t, i]))

  // The height of each stretch between two of these times.
  const folded: number[] = []
  const heights = times.slice(0, -1).map((from, i) => {
    const to = times[i + 1]!
    const free = !spans.some((s) => s.from < to && s.to > from) && !reserved.some((r) => r.warm < to && r.from > from)
    if (free && to - from > FOLD_AFTER_MS && daylight.some((b) => b.from <= from && b.to >= to)) {
      folded.push(i)
      return FOLD_HEIGHT
    }
    return ((to - from) / 60_000) * PX_PER_MINUTE
  })
  for (const s of [...spans, ...reserved.filter((r) => r.to > r.from)]) {
    const a = index.get(s.from)!
    const b = index.get(s.to)!
    let height = 0
    for (let i = a; i < b; i++) height += heights[i]!
    if (height < MIN_BLOCK) for (let i = a; i < b; i++) heights[i]! *= MIN_BLOCK / height
  }
  const ys = [0]
  heights.forEach((h, i) => ys.push(ys[i]! + h))

  const yOf = (t: number) => interpolate(times, ys, t)
  const timeAt = (y: number) => interpolate(ys, times, y)
  const height = ys[ys.length - 1]!

  const boxes = spans.map((s) => ({ s, top: yOf(s.from), bottom: yOf(s.to) }))
  const blocks = boxes.map(({ s, top, bottom }, i): Block => {
    const above = i === 0 ? 0 : Math.max(...boxes.slice(0, i).map((b) => b.bottom))
    const below = boxes[i + 1]?.top ?? height
    const missing = Math.max(0, (TAP - (bottom - top)) / 2)
    // Half of the free space at most, the other half is the neighbour's.
    const up = Math.min(missing, Math.max(0, top - above) / 2)
    const down = Math.min(missing, Math.max(0, below - bottom) / 2)
    return {
      obs: s.obs, top, height: bottom - top, twoLines: bottom - top >= TWO_LINES, lane: s.lane, lanes: s.lanes,
      tapTop: top - up, tapHeight: bottom - top + up + down,
    }
  })

  const folds = folded.map((i): Fold => {
    const inside = reserved.find((r) => r.from <= times[i]! && r.to >= times[i + 1]!)
    return { top: ys[i]!, height: FOLD_HEIGHT, from: times[i]!, to: times[i + 1]!, ...(inside ? { reserved: inside.r.reason } : {}) }
  })
  const bands = reserved.map(({ r, warm, from, to }): ReservedBand => ({
    reservation: r,
    top: yOf(from),
    height: yOf(to) - yOf(from),
    label: to > from && !folds.some((f) => f.from === from),
    warmUp: from > warm ? { top: yOf(warm), height: yOf(from) - yOf(warm) } : null,
  }))
  const hours: { t: number; y: number }[] = []
  for (let t = Math.ceil(night.start / 3_600_000) * 3_600_000; t < night.end; t += 3_600_000) {
    if (!folds.some((f) => f.from < t && t < f.to)) hours.push({ t, y: yOf(t) })
  }
  return {
    height, blocks, hours, folds, reserved: bands, yOf, timeAt,
    bands: sky.map((b) => ({ top: yOf(b.from), height: yOf(b.to) - yOf(b.from), level: b.level })),
  }
}

export const clock = (t: number): string => new Date(t).toISOString().slice(11, 16)

export function lengthText(ms: number): string {
  const minutes = Math.round(ms / 60_000)
  if (minutes < 1) return `${Math.round(ms / 1000)} s`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`
}

// The portal's colors, by the position in its project list, so that both show a project the same.
const COLORS = ['#4e79a7', '#f28e2b', '#59a14f', '#76b7b2', '#e15759', '#b07aa1', '#edc948', '#ff9da7']
export const projectColor = (index: number): string => (index < 0 ? '#6c757d' : COLORS[index % COLORS.length]!)

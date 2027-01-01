import { describe, expect, it } from 'vitest'
import { nightOf, skyBands } from '../features/portal/night'
import type { Observation } from '../features/portal/observations'
import { FOLD_HEIGHT, GRACE_MS, MIN_BLOCK, clock, isRunning, isShown, layoutTimeline, lengthText, projectColor } from '../features/portal/timeline'
import { DONE_NIGHT, PLANNED_NIGHT, SITE } from './nightsFixture'

const NOW = Date.parse('2026-12-24T01:22:00Z')
const layoutOf = (date: string, list: Observation[], now = NOW) => {
  const night = nightOf(SITE, date)
  return { night, line: layoutTimeline(list, night, skyBands(SITE, night), now) }
}
const obs = (id: number, start: string, minutes: number, state = 'pending'): Observation => ({
  id, task: `T${id}`, start: Date.parse(start), end: Date.parse(start) + minutes * 60_000, state, target: '', priority: null, obsnum: null, failureReason: null, archiveUrl: null,
})

describe.each([
  ['planned', PLANNED_NIGHT],
  ['done', DONE_NIGHT],
])('a real night, %s', (_name, { date, observations }) => {
  const { night, line } = layoutOf(date, observations)

  it('shows every observation in order, with room for its text and without covering another', () => {
    expect(line.blocks.map((b) => b.obs.id)).toEqual(observations.map((o) => o.id))
    line.blocks.forEach((b, i) => {
      expect(b.height).toBeGreaterThanOrEqual(MIN_BLOCK - 0.001)
      expect(b.lanes).toBe(1)
      const next = line.blocks[i + 1]
      if (!next) return
      expect(b.top + b.height).toBeLessThanOrEqual(next.top + 0.001)
      expect(b.tapTop + b.tapHeight).toBeLessThanOrEqual(next.tapTop + 0.001)
    })
  })
  it('never goes backwards in time, and a place can be turned back into its time', () => {
    let last = -1
    for (let t = night.start; t <= night.end; t += 60_000) {
      const y = line.yOf(t)
      expect(y).toBeGreaterThan(last)
      expect(Math.abs(line.timeAt(y) - t)).toBeLessThan(1000)
      last = y
    }
    expect(last).toBeCloseTo(line.height)
  })
  it('is a few phone screens long', () => {
    expect(line.height).toBeGreaterThan(1500)
    expect(line.height).toBeLessThan(2600)
  })
})

describe('the timeline', () => {
  it('folds long free time in daylight, never at night', () => {
    const { line } = layoutOf(DONE_NIGHT.date, DONE_NIGHT.observations)
    const dark = skyBands(SITE, nightOf(SITE, DONE_NIGHT.date)).filter((b) => b.level !== 'day')
    expect(line.folds.length).toBe(2)
    for (const f of line.folds) {
      expect(f.height).toBe(FOLD_HEIGHT)
      expect(dark.every((b) => b.to <= f.from || b.from >= f.to)).toBe(true)
      expect(line.hours.some((h) => f.from < h.t && h.t < f.to)).toBe(false)
    }
    // Two free hours after the flats, in the dark: at full length.
    expect(line.yOf(Date.parse('2026-12-20T02:30:00Z')) - line.yOf(Date.parse('2026-12-20T00:30:00Z'))).toBeCloseTo(180)
  })
  it('works for an empty night and without coordinates', () => {
    const empty = layoutOf('2026-12-23', []).line
    expect(empty.blocks).toEqual([])
    expect(empty.height).toBeGreaterThan(0)
    const night = nightOf(null, '2026-12-23')
    const plain = layoutTimeline([obs(1, '2026-12-23T20:00:00Z', 60)], night, [], NOW)
    expect(plain.height).toBeCloseTo(1440 * 1.5)
    expect(plain.bands).toEqual([])
    expect(plain.hours.length).toBe(24)
  })
  it('puts overlapping observations side by side', () => {
    const { line } = layoutOf('2026-12-23', [obs(1, '2026-12-24T03:00:00Z', 60), obs(2, '2026-12-24T03:30:00Z', 60), obs(3, '2026-12-24T04:10:00Z', 30), obs(4, '2026-12-24T06:00:00Z', 30)])
    expect(line.blocks.map((b) => [b.lane, b.lanes])).toEqual([[0, 2], [1, 2], [0, 2], [0, 1]])
  })
  it('makes no columns for a few seconds', () => {
    const { line } = layoutOf('2026-12-23', [obs(1, '2026-12-24T03:00:00Z', 30.1), obs(2, '2026-12-24T03:30:00Z', 30)])
    expect(line.blocks.map((b) => b.lanes)).toEqual([1, 1])
    expect(line.blocks[0]!.top + line.blocks[0]!.height).toBeCloseTo(line.blocks[1]!.top)
  })
  it('lets a running observation reach the present, for a while', () => {
    const running = obs(1, '2026-12-24T01:00:00Z', 10, 'in_progress')
    const { line } = layoutOf('2026-12-23', [running])
    const b = line.blocks[0]!
    expect(b.top + b.height).toBeCloseTo(line.yOf(NOW))
    expect(isRunning(running, running.end + GRACE_MS - 1)).toBe(true)
    expect(isRunning(running, running.end + GRACE_MS)).toBe(false)
  })
  it('cuts at the ends of the night and copes with an observation without length', () => {
    const { night, line } = layoutOf('2026-12-23', [obs(1, '2026-12-23T18:00:00Z', 120), obs(2, '2026-12-24T03:00:00Z', 0), obs(3, '2026-12-20T03:00:00Z', 10)])
    expect(line.blocks.map((b) => b.obs.id)).toEqual([1, 2])
    expect(line.blocks[0]!.top).toBe(0)
    expect(line.blocks[1]!.height).toBeCloseTo(MIN_BLOCK)
    expect(line.yOf(night.start - 1e6)).toBe(0)
  })
  it('hides a pending observation once its time is over', () => {
    const o = obs(1, '2026-12-24T01:00:00Z', 10)
    expect(isShown(o, NOW)).toBe(false)
    expect(isShown(o, o.start)).toBe(true)
    expect(isShown({ ...o, state: 'completed' }, NOW)).toBe(true)
  })
  it('writes times and lengths', () => {
    expect(clock(NOW)).toBe('01:22')
    expect([20_000, 204_000, 3_600_000, 10_260_000].map(lengthText)).toEqual(['20 s', '3 min', '1 h', '2 h 51 min'])
    expect(projectColor(8)).toBe(projectColor(0))
    expect(projectColor(-1)).toBe('#6c757d')
  })
})

describe('reserved time', () => {
  const SKY_DATE = '2026-12-23'
  const reservation = (id: number, start: string, end: string, warm = 0) => ({
    id, start: Date.parse(start), end: Date.parse(end), blockedStart: Date.parse(start) - warm * 60_000, blockedEnd: Date.parse(end),
    reason: `R${id}`, createdBy: null, camerasUnplugged: warm > 0,
  })
  const layout = (list: Observation[], reserved: ReturnType<typeof reservation>[], date = SKY_DATE) => {
    const night = nightOf(SITE, date)
    return { night, line: layoutTimeline(list, night, skyBands(SITE, night), NOW, reserved) }
  }
  const monotonic = ({ night, line }: ReturnType<typeof layout>) => {
    for (let t = night.start, last = -1; t <= night.end; t += 60_000) {
      const y = line.yOf(t)
      expect(y).toBeGreaterThan(last)
      last = y
    }
  }

  it('lies behind an observation that still runs, in one column, with the warm-up before it', () => {
    const { night, line } = layout([obs(1, '2026-12-24T03:50:00Z', 60, 'completed')], [reservation(7, '2026-12-24T04:00:00Z', '2026-12-24T06:00:00Z', 45)])
    expect(line.blocks[0]!.lanes).toBe(1)
    const [band] = line.reserved
    expect(band!.top).toBeCloseTo(line.yOf(Date.parse('2026-12-24T04:00:00Z')))
    expect(band!.top + band!.height).toBeCloseTo(line.yOf(Date.parse('2026-12-24T06:00:00Z')))
    expect(band!.warmUp!.top).toBeCloseTo(line.yOf(Date.parse('2026-12-24T03:15:00Z')))
    expect(band!.warmUp!.top + band!.warmUp!.height).toBeCloseTo(band!.top)
    monotonic({ night, line })
  })
  it('of some minutes still has room for its text', () => {
    const l = layout([], [reservation(7, '2026-12-24T04:00:00Z', '2026-12-24T04:03:00Z')])
    expect(l.line.reserved[0]).toMatchObject({ height: MIN_BLOCK, label: true, warmUp: null })
    monotonic(l)
  })
  it('in daylight is folded and says why, not that it is free', () => {
    const night = nightOf(SITE, SKY_DATE)
    const day = skyBands(SITE, night).filter((b) => b.level === 'day').sort((a, b) => b.to - b.from - (a.to - a.from))[0]!
    const from = new Date(day.from + 600_000).toISOString()
    const l = layout([], [reservation(7, from, new Date(day.from + 600_000 + 2 * 3_600_000).toISOString())])
    const fold = l.line.folds.find((f) => f.reserved !== undefined)!
    expect(fold).toMatchObject({ reserved: 'R7', height: FOLD_HEIGHT })
    expect(fold.to - fold.from).toBe(2 * 3_600_000)
    expect(l.line.reserved[0]!.label).toBe(false)
    monotonic(l)
  })
  it('over noon is in both nights, each with its part', () => {
    const { start, end } = nightOf(SITE, SKY_DATE)
    const long = reservation(7, new Date(end - 3_600_000).toISOString(), new Date(end + 7_200_000).toISOString(), 45)
    const first = layout([], [long])
    expect(first.line.reserved[0]!.top + first.line.reserved[0]!.height).toBeCloseTo(first.line.height)
    const second = layout([], [long], '2026-12-24')
    expect(second.night.start).toBe(end)
    expect(second.line.reserved[0]).toMatchObject({ top: 0, warmUp: null })
    expect(layout([], [reservation(8, new Date(start - 7_200_000).toISOString(), new Date(start).toISOString())]).line.reserved).toEqual([])
  })
  it('only the warm-up is in this night: no empty band, no label', () => {
    const { end } = nightOf(SITE, SKY_DATE)
    const l = layout([], [reservation(7, new Date(end).toISOString(), new Date(end + 3_600_000).toISOString(), 45)])
    expect(l.line.reserved[0]).toMatchObject({ height: 0, label: false })
    expect(l.line.reserved[0]!.warmUp!.height).toBeGreaterThan(0)
  })
  it('a warm-up during the reservation before begins after it', () => {
    const { line } = layout([], [reservation(8, '2026-12-24T05:15:00Z', '2026-12-24T06:00:00Z', 45), reservation(7, '2026-12-24T04:00:00Z', '2026-12-24T05:00:00Z')])
    expect(line.reserved.map((r) => r.reservation.id)).toEqual([7, 8])
    expect(line.reserved[1]!.warmUp!.top).toBeCloseTo(line.reserved[0]!.top + line.reserved[0]!.height)
  })
})

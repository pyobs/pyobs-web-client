import { describe, it, expect } from 'vitest'
import { airmass, airmassTicks, hourTicks, layoutChart, linePath, monthTicks, nearestIndex, readoutAt, scale, type ChartSpec } from '../features/portal/chart'
import { nightSpec, parseVisibility, yearSpec } from '../features/portal/visibility'

describe('scales and paths', () => {
  it('maps a domain onto a range, in either direction', () => {
    expect(scale([0, 10], [100, 200])(5)).toBe(150)
    expect(scale([0, 90], [200, 0])(45)).toBe(100)
    expect(scale([5, 5], [10, 20])(7)).toBe(10)
  })
  it('breaks the line at a gap', () => {
    const s = (v: number) => v
    expect(linePath([0, 1, 2, 3], [1, null, 2, 3], s, s)).toBe('M0,1 M2,2 L3,3')
    expect(linePath([0], [null], s, s)).toBe('')
    expect(linePath([0, 1], [NaN, 2], s, s)).toBe('M1,2')
  })
  it('finds the nearest point', () => {
    expect(nearestIndex([], 1)).toBe(-1)
    expect(nearestIndex([0, 10, 20], 4)).toBe(0)
    expect(nearestIndex([0, 10, 20], 6)).toBe(1)
    expect(nearestIndex([0, 10, 20], 99)).toBe(2)
    expect(nearestIndex([5], 1)).toBe(0)
  })
})

describe('ticks', () => {
  it('puts hours on whole hours, fewer when they do not fit', () => {
    const start = Date.parse('2026-12-11T16:20:00Z')
    const end = Date.parse('2026-12-12T07:10:00Z')
    expect(hourTicks(start, end, 20).map((t) => t.label).slice(0, 3)).toEqual(['17:00', '18:00', '19:00'])
    const sparse = hourTicks(start, end, 6)
    expect(sparse.length).toBeLessThanOrEqual(6)
    expect(sparse.every((t) => new Date(t.v).getUTCMinutes() === 0)).toBe(true)
  })
  it('names the months', () => {
    expect(monthTicks(2026, false).map((t) => t.label).join(' ')).toBe('Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec')
    expect(monthTicks(2026, true)[0]!.label).toBe('J')
    expect(monthTicks(2026, false)[1]!.v).toBe(Date.UTC(2026, 1, 1))
  })
  it('gives airmass as the portal does', () => {
    expect(airmass(90)).toBeCloseTo(1)
    expect(airmassTicks([30]).map((t) => t.label)).toEqual(['2.00'])
  })
})

const spec: ChartSpec = {
  xDomain: [0, 100],
  xTicks: [{ v: 0, label: 'a' }, { v: 50, label: 'b' }, { v: 200, label: 'out' }],
  yDomain: [0, 90],
  yTicks: [{ v: 0, label: '0' }],
  rightTicks: [{ v: 45, label: '1.41' }],
  series: [
    { name: 'A', color: 'red', x: [0, 50, 100], y: [0, 45, null], unit: '°' },
    { name: 'B', color: 'blue', x: [0, 50, 100], y: [1, 2, 3], drawn: false, digits: 0 },
  ],
  bands: [{ x0: -50, x1: 25, fill: 'x' }],
  marks: [{ x: 50, color: 'w' }, { x: 500, color: 'w' }],
  formatX: (x) => `t${x}`,
}

describe('layout', () => {
  const l = layoutChart(spec, 200, 100, { left: 20, right: 20, top: 10, bottom: 10 })
  it('keeps what is inside, clips bands, leaves undrawn series out', () => {
    expect(l.plot).toEqual({ left: 20, top: 10, width: 160, height: 80 })
    expect(l.lines.map((x) => x.name)).toEqual(['A'])
    expect(l.lines[0]!.d).toBe('M20,90 L100,50')
    expect(l.bands).toEqual([{ x: 20, width: 40, fill: 'x' }])
    expect(l.marks).toHaveLength(1)
    expect(l.xTicks.map((t) => t.label)).toEqual(['a', 'b'])
    expect(l.rightTicks).toEqual([{ py: 50, label: '1.41' }])
  })
  it('turns a pixel back into data', () => {
    expect(l.xAt(100)).toBe(50)
    expect(l.px(50)).toBe(100)
  })
})

describe('readout', () => {
  it('reads every series at the nearest point, and says so for a gap', () => {
    expect(readoutAt(spec, 48)).toEqual({
      x: 50,
      text: 't50',
      values: [{ name: 'A', color: 'red', text: '45.0°' }, { name: 'B', color: 'blue', text: '2' }],
    })
    expect(readoutAt(spec, 99)!.values[0]!.text).toBe('no value')
    expect(readoutAt({ ...spec, series: [] }, 1)).toBeNull()
  })
})

const night = {
  times_utc: ['2026-12-11T17:00:00', '2026-12-11T18:00:00', '2026-12-11T19:00:00'],
  elevation_deg: [10, 20, 30],
  moon_elevation_deg: [-5, 5, 15],
  moon_distance_deg: [90, 91, 92],
  twilight_evening_utc: '2026-12-11T17:30:00',
  twilight_morning_utc: '2026-12-11T18:30:00',
}
const year = { dates: ['2026-01-15', '2026-02-15', '2026-03-15'], elevation_deg: [40, null, 55.5] }

describe('visibility', () => {
  it('reads the portal answer, times without a zone as UTC', () => {
    const v = parseVisibility({ night, year })!
    expect(v.night.times[0]).toBe(Date.parse('2026-12-11T17:00:00Z'))
    expect(v.night.darkFrom).toBe(Date.parse('2026-12-11T17:30:00Z'))
    expect(v.year.elevation).toEqual([40, null, 55.5])
  })
  it('rejects what does not fit', () => {
    expect(parseVisibility(null)).toBeNull()
    expect(parseVisibility({ night: { ...night, elevation_deg: [1] }, year })).toBeNull()
    expect(parseVisibility({ night: { ...night, times_utc: ['x', 'y', 'z'] }, year })).toBeNull()
    expect(parseVisibility({ night, year: { dates: ['2026-01-15'], elevation_deg: [1] } })).toBeNull()
    expect(parseVisibility({ night, year: { ...year, elevation_deg: [1, 'a', 2] } })).toBeNull()
  })
  it('builds the night chart: dark band, moon distance only in the readout, now when it is in the night', () => {
    const v = parseVisibility({ night, year })!
    const s = nightSpec(v.night, Date.parse('2026-12-11T18:00:00Z'))
    expect(s.series.map((x) => x.name)).toEqual(['Elevation', 'Moon elevation', 'Moon distance'])
    expect(s.yDomain).toEqual([0, 90])
    expect(readoutAt(s, Date.parse('2026-12-11T18:00:00Z'))!.text).toBe('18:00 UTC')
    expect(readoutAt(s, Date.parse('2026-12-11T18:00:00Z'))!.values[2]).toMatchObject({ name: 'Moon distance', text: '91°' })
    const l = layoutChart(s, 300, 200)
    expect(l.bands).toHaveLength(1)
    expect(l.marks).toHaveLength(1)
    expect(layoutChart(nightSpec(v.night, Date.parse('2026-12-12T18:00:00Z')), 300, 200).marks).toHaveLength(0)
  })
  it('builds the year chart over the calendar year with a gap in the line', () => {
    const v = parseVisibility({ night, year })!
    const s = yearSpec(v.year, Date.parse('2026-02-01T00:00:00Z'), true)
    expect(s.xDomain).toEqual([Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31)])
    expect(s.xTicks[0]!.label).toBe('J')
    expect(layoutChart(s, 300, 200).lines[0]!.d.split('M').length - 1).toBe(2)
    expect(readoutAt(s, Date.UTC(2026, 1, 15))!.text).toBe('15 Feb')
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseConfig, parseCurrent, parseHistory, parseSensors, parseVerdicts, utc, weatherApiOf, type Limit, type StationSensor } from '../features/weather/api'
import { createPoll, nextDelay } from '../features/weather/poll'
import { dateText, decidingLimits, limitText, lineColor, loadPeriod, mergeHistory, nights, removeWeatherPeriod, savePeriod, typesOf, usableLimits, valueRows, valueText, verdictOf, verdictSpans, weatherChart } from '../features/weather/weather'
import { layoutChart, readoutAt } from '../utils/chart'

const l = (type: 'danger' | 'warning', min: number | null, max: number | null): Limit => ({ type, min, max })
const WIND = [l('danger', 45, null), l('warning', 35, 45)]
const RAIN = [l('danger', 0.5, 1)]
const SUN = [l('danger', null, 0)]
const row = (code: string, station: string, value: number | null, good: boolean | null, limits: Limit[] = []): StationSensor => ({ code, name: code.toUpperCase(), unit: 'u', station, stationName: `Station ${station}`, value, good, limits })
const current = (good: boolean, sensors: Record<string, [boolean | null, number | null]>, stale = false) => ({
  good, stale, evaluatedAt: Date.UTC(2026, 11, 25), sensors: Object.fromEntries(Object.entries(sensors).map(([k, [g, value]]) => [k, { good: g, value }])),
})

describe('answers of pyobs-weather', () => {
  it('takes times without a zone as UTC', () => {
    expect(utc('2026-12-25T00:00:00.500')).toBe(Date.UTC(2026, 11, 25, 0, 0, 0, 500))
    expect(utc('2026-12-25T00:00:00Z')).toBe(utc('2026-12-25T01:00:00+01:00'))
    expect(utc('soon')).toBeNull()
  })
  it('leaves out what does not fit and keeps the rest', () => {
    expect(parseSensors([{ type_code: 'temp', station_code: 'a', value: 'x', good: 1, limits: [{ type: 'danger', min: 1 }, { type: 'odd' }, 3] }, { type_code: 'temp' }, null])).toEqual([
      { code: 'temp', name: 'temp', unit: '', station: 'a', stationName: 'a', value: null, good: null, limits: [l('danger', 1, null)] },
    ])
    expect(parseHistory({ stations: [{ code: 'a', data: [{ time: '2026-12-25T00:05:00Z', value: 2 }, { time: '2026-12-25T00:00:00Z', value: 1 }, { time: 'x', value: 1 }, { time: '2026-12-25T00:10:00Z', value: null }] }, {}] })?.[0]?.points.map((p) => p.value)).toEqual([1, 2])
    expect(parseVerdicts({ changes: [{ time: '2026-12-25T00:00:00Z', good: true }, { good: true }], sun: { time: ['2026-12-25T00:00:00'], alt: [-3, 4] } })).toEqual({ changes: [{ time: Date.UTC(2026, 11, 25), good: true }], sun: [{ time: Date.UTC(2026, 11, 25), value: -3 }] })
    expect(parseCurrent({ good: true, sensors: { a: { good: null }, b: 3 } })).toMatchObject({ stale: false, evaluatedAt: null, sensors: { a: { good: null, value: null } } })
  })
  it('refuses anything else', () => {
    for (const raw of [null, 'x', [], {}]) for (const parse of [parseConfig, parseCurrent, parseHistory, parseVerdicts]) expect(parse(raw)).toBeNull()
    expect(parseSensors({})).toBeNull()
  })
  it('finds the API in the site file', () => {
    expect(weatherApiOf({ services: [{ type: 'weather', url: 'https://w.x.org/' }] })).toBe('https://w.x.org/api/')
    expect(weatherApiOf({ services: [{ type: 'weather', url: 'https://w.x.org/', api: 'https://x.org/w/api' }] })).toBe('https://x.org/w/api/')
    expect(weatherApiOf({ services: [] })).toBeNull()
  })
})

describe('limits', () => {
  it('says both ends in words, in both directions', () => {
    expect(limitText(WIND)).toBe('bad above 45, good below 35')
    expect(limitText([l('danger', null, -5), l('warning', -5, 2.5)])).toBe('bad below -5, good above 2.5')
    expect(limitText(RAIN)).toBe('bad if yes')
    expect(limitText([l('danger', 0, 0.5)])).toBe('bad if no')
    expect(limitText([])).toBe('')
  })
  it('does not show a switch, which the API reports the wrong way round', () => {
    expect(usableLimits(SUN)).toEqual([])
    expect(limitText(SUN)).toBe('')
  })
  it('uses the stations that decide, not the average', () => {
    const wide = [l('danger', 55, null), l('warning', 45, 55)]
    expect(decidingLimits([row('wind', 'average', 3, null, WIND), row('wind', 'a', 3, true, wide)], 'wind')).toEqual(wide)
    expect(decidingLimits([row('wind', 'a', 3, true, WIND), row('wind', 'b', 3, true, wide)], 'wind')).toBeNull()
    expect(decidingLimits([row('temp', 'a', 3, null)], 'temp')).toEqual([])
  })
  it('writes values', () => {
    expect([valueText(null, '%', []), valueText(0, '', RAIN), valueText(1, '0/1', RAIN), valueText(15.66, '%', []), valueText(0, '°C', [])]).toEqual(['no data', 'no', 'yes', '15.7 %', '0.0 °C'])
  })
})

describe('verdictOf', () => {
  const at = Date.UTC(2026, 11, 24, 23, 56)
  const v = (good: boolean) => ({ changes: [{ time: at, good }], sun: [] })
  it('good, with the time of the last change', () => {
    expect(verdictOf(current(true, { wind: [true, 3] }), [], null, v(true))).toEqual({ kind: 'good', title: 'Good', reasons: [], since: at })
    expect(verdictOf(current(true, { wind: [true, 3] }), [], null, v(false)).since).toBeNull()
  })
  it('bad because of the sun: too high at night telescopes, too low at a solar one', () => {
    const solar = [row('sunalt', 'o', -59.7, false, [l('danger', 15, null)])]
    expect(verdictOf(current(false, { sunalt: [false, -59.7], wind: [true, 3] }), solar, null, null)).toMatchObject({ kind: 'bad', reasons: ['Sun at \u221260°'] })
    expect(verdictOf(current(false, { sunalt: [false, 12], wind: [true, 3] }), [row('sunalt', 'o', 12, false, SUN)], null, v(false))).toMatchObject({ kind: 'bad', reasons: ['Sun at 12°'] })
  })
  it('no data at all is not bad weather, and names the station', () => {
    expect(verdictOf(current(false, { wind: [false, null], sunalt: [true, -30] }), [row('wind', 'a', null, false, WIND)], null, null)).toEqual({ kind: 'noData', title: 'No data', reasons: ['No data, counts as bad: WIND (Station a)'], since: null })
  })
  it('really bad and no data together', () => {
    const sensors = [row('rain', 'a', 1, false, RAIN), row('sky', 'b', null, false, WIND), row('humid', 'a', 91, false, WIND), row('humid', 'b', null, false, WIND)]
    expect(verdictOf(current(false, { rain: [false, 1], humid: [false, 91], sky: [false, null] }), sensors, null, null)).toMatchObject({ kind: 'bad', reasons: ['RAIN, HUMID', 'No data, counts as bad: SKY (Station b)'] })
  })
  it('not evaluated, and nothing with a verdict', () => {
    expect(verdictOf(current(false, { wind: [true, 3] }, true), [], null, v(false))).toMatchObject({ kind: 'noData', title: 'No verdict', since: null })
    expect(verdictOf(current(true, { temp: [null, 3] }), [], null, null)).toMatchObject({ kind: 'unknown', reasons: [] })
  })
})

describe('order and rows', () => {
  const sensors = [row('temp', 'a', 1, null), row('wind', 'a', 50, false, WIND), row('wind', 'b', null, true, WIND)]
  it('puts sensors with a verdict first, and works without a config', () => {
    const type = (code: string) => ({ code, name: code, unit: '' })
    expect(typesOf({ values: [type('temp'), type('wind')], plots: [type('wind')] }, sensors, 'values').map((t) => t.code)).toEqual(['wind', 'temp'])
    expect(typesOf(null, sensors, 'plots').map((t) => t.name)).toEqual(['WIND', 'TEMP'])
  })
  it('shows a missing value as no data, also if it counts as good', () => {
    const [wind] = valueRows(null, current(false, { wind: [false, 50] }), sensors)
    expect(wind).toMatchObject({ text: '50.0 u', tone: 'bad', limit: 'bad above 45, good below 35' })
    expect(wind?.stations.map((s) => [s.text, s.tone])).toEqual([['50.0 u', 'bad'], ['no data', 'none']])
  })
})

describe('history', () => {
  const T = Date.UTC(2026, 11, 25)
  const M = 60_000
  const p = (min: number, value: number) => ({ time: T + min * M, value })
  const h = (code: string, ...points: { time: number; value: number }[]) => ({ code, name: code, color: '', points })
  it('adds what is new: nothing twice, nothing too old, a silent station stays', () => {
    const merged = mergeHistory([h('a', p(0, 1), p(5, 2), p(10, 3)), h('b', p(5, 9))], [h('a', p(10, 4), p(15, 5))], T + 5 * M)
    expect(merged.map((s) => [s.code, s.points.map((x) => x.value)])).toEqual([['a', [2, 4, 5]], ['b', [9]]])
  })
  it('finds the nights', () => {
    expect(nights([p(0, 10), p(10, -10), p(20, -5), p(30, 5), p(40, 5)])).toEqual([{ from: T + 5 * M, to: T + 25 * M }])
    expect(nights([p(0, 1)])).toEqual([])
  })
  it('good and bad over time, the other way round before the first change', () => {
    const v = { changes: [{ time: T + 10 * M, good: false }, { time: T + 20 * M, good: true }], sun: [] }
    expect(verdictSpans(v, T, T + 30 * M).map((s) => [(s.from - T) / M, (s.to - T) / M, s.good])).toEqual([[0, 10, true], [10, 20, false], [20, 30, true]])
    expect(verdictSpans(v, T + 25 * M, T + 30 * M)).toEqual([{ from: T + 25 * M, to: T + 30 * M, good: true }])
    expect(verdictSpans({ changes: [], sun: [] }, T, T + M)).toEqual([])
  })

  const type = (code: string, unit = 'km/h') => ({ code, name: code, unit })
  const chart = (code: string, limits: Limit[], ...history: ReturnType<typeof h>[]) => weatherChart(type(code), history, limits, [], T, T + 180 * M, true)
  it('has the limit in the chart, however far away', () => {
    const spec = chart('wind', WIND, h('a', p(5, 3), p(10, 4)))
    expect(spec?.yDomain[1]).toBeGreaterThan(45)
    const layout = layoutChart(spec!, 320, 170)
    expect(layout.yBands).toHaveLength(2)
    // the bad range reaches the top
    expect(layout.yBands[0]?.y).toBe(layout.plot.top)
  })
  it('does not draw over a gap, nor read a value there', () => {
    const spec = chart('temp', [], h('a', p(0, 1), p(5, 1), p(60, 2), p(65, 2)), h('b', p(0, 5), p(5, 5)))!
    expect(layoutChart(spec, 320, 170).lines[0]?.d.match(/M/g)).toHaveLength(2)
    expect(readoutAt(spec, T + 65 * M)?.values.map((x) => x.text)).toEqual(['2.0 km/h', 'no value'])
  })
  it('says when there is nothing, leaves out a silent station', () => {
    expect(chart('temp', [])).toBeNull()
    expect(chart('temp', [], h('a', p(-60, 1)))).toBeNull()
    expect(chart('temp', [], h('a'), h('b', p(5, 1)))?.series.map((s) => s.name)).toEqual(['b'])
  })
  it('draws a direction as dots and rain as steps', () => {
    const wind = chart('winddir', [], h('a', p(0, 359), p(5, 1)))!
    expect(layoutChart(wind, 320, 170).lines[0]).toMatchObject({ dots: true })
    expect(layoutChart(wind, 320, 170).lines[0]?.d).toMatch(/^M[\d.,]+h0 M[\d.,]+h0$/)
    const rain = chart('rain', RAIN, h('a', p(0, 0), p(5, 1)))
    expect(rain?.series[0]?.step).toBe(true)
    expect(rain?.yTicks.map((t) => t.label)).toEqual(['no', 'yes'])
  })
  it('makes dark station colours visible and replaces anything else', () => {
    expect(lineColor('rgba(255, 200, 0, 1)', 0)).toBe('rgb(255, 200, 0)')
    expect(lineColor('rgba(0, 0, 0, 1)', 0)).not.toBe('rgb(0, 0, 0)')
    expect(lineColor('url(https://x.org)', 1)).toBe('#ffa94d')
  })
  it('names the day of an older time', () => {
    expect(dateText(T, T + 60 * M)).toBe('00:00 UT')
    expect(dateText(T, T + 48 * 60 * M)).toBe('25 Dec 00:00 UT')
  })
  it('remembers the period per site', () => {
    savePeriod('A.org', 3)
    expect([loadPeriod('a.org'), loadPeriod('b.org')]).toEqual([3, 24])
    removeWeatherPeriod('a.org')
    expect(loadPeriod('a.org')).toBe(24)
  })
})

describe('createPoll', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  it('slows down after failures', () => {
    expect([0, 1, 2, 3, 9].map((f) => nextDelay(60_000, f))).toEqual([60_000, 30_000, 60_000, 120_000, 300_000])
  })
  it('asks one at a time, not while paused, at once on return, and stops', async () => {
    let answer: (ok: boolean) => void = () => undefined
    const run = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)))
    const poll = createPoll(run, 10_000, true)
    poll.start()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(run).toHaveBeenCalledTimes(0)
    poll.setPaused(false)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(run).toHaveBeenCalledTimes(1)
    // asked for while one is running: right after it
    poll.now()
    answer(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(2)
    answer(true)
    await vi.advanceTimersByTimeAsync(9_000)
    expect(run).toHaveBeenCalledTimes(2)
    poll.setPaused(true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(run).toHaveBeenCalledTimes(2)
    poll.setPaused(false)
    expect(run).toHaveBeenCalledTimes(3)
    answer(false)
    poll.stop()
    await vi.advanceTimersByTimeAsync(600_000)
    expect(run).toHaveBeenCalledTimes(3)
  })
})

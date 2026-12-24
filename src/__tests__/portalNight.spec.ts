import { describe, expect, it } from 'vitest'
import { DAY, isDate, nightAt, nightLabel, nightOf, skyBands, stepDate, sunAltitude, sunriseOf, tonight } from '../features/portal/night'
import { sunAltitude as appSunAltitude } from '../utils/sun'

const MCDONALD = { latitude: 30.6715, longitude: -104.0217 }
const SIDING = { latitude: -31.27, longitude: 149.06 }
const at = (text: string) => Date.parse(text)
const minutes = (a: number, b: number) => Math.abs(a - b) / 60_000

describe('nights', () => {
  it('go from local noon to local noon and are named after the evening, west and east', () => {
    // Noon at McDonald is about 18:56 UTC.
    const west = nightAt(MCDONALD, at('2026-12-24T01:22:00Z'))
    expect(west.date).toBe('2026-12-23')
    expect(minutes(west.start, at('2026-12-23T18:56:00Z'))).toBeLessThan(1)
    expect(west.end - west.start).toBe(DAY)
    // Noon at Siding Spring is about 02:04 UTC: the evening of the 24th is still the 24th in UTC.
    expect(nightAt(SIDING, at('2026-12-24T12:00:00Z')).date).toBe('2026-12-24')
    expect(nightAt(SIDING, at('2026-12-24T01:30:00Z')).date).toBe('2026-12-23')
  })
  it('contain the time they were asked for', () => {
    for (const site of [MCDONALD, SIDING, null]) {
      for (let t = at('2026-12-30T00:00:00Z'); t < at('2027-01-02T00:00:00Z'); t += 3_600_000) {
        const night = nightAt(site, t)
        expect(night.start <= t && t < night.end).toBe(true)
        expect(nightOf(site, night.date)).toEqual(night)
      }
    }
  })
  it('step over the end of the year', () => {
    expect(stepDate('2026-12-31', 1)).toBe('2027-01-01')
    expect(stepDate('2027-01-01', -1)).toBe('2026-12-31')
    expect(nightLabel(nightOf(null, '2027-01-01'))).toBe('1 Jan 2027')
  })
  it('take only real dates', () => {
    expect(isDate('2026-12-23')).toBe(true)
    for (const bad of ['2026-02-30', '2026-13-01', 'x', '', null, ['2026-12-23']]) expect(isDate(bad)).toBe(false)
  })
})

describe('the sun', () => {
  it('agrees with the calculation of the site cards', () => {
    for (let t = at('2026-01-01T00:00:00Z'); t < at('2027-01-01T00:00:00Z'); t += 37 * 3_600_000) {
      const other = appSunAltitude({ latitudeDeg: MCDONALD.latitude, longitudeDeg: MCDONALD.longitude }, new Date(t))
      expect(Math.abs(sunAltitude(MCDONALD.latitude, MCDONALD.longitude, t) - other)).toBeLessThan(0.05)
    }
  })
  it('gives nine bands without gaps from noon to noon', () => {
    const night = nightOf(MCDONALD, '2026-12-23')
    const bands = skyBands(MCDONALD, night)
    expect(bands.map((b) => b.level)).toEqual(['day', 'civil', 'nautical', 'astro', 'night', 'astro', 'nautical', 'civil', 'day'])
    expect(bands[0]!.from).toBe(night.start)
    expect(bands[8]!.to).toBe(night.end)
    bands.slice(1).forEach((b, i) => expect(b.from).toBe(bands[i]!.to))
  })
  it('knows days without sunrise and portals without coordinates', () => {
    const pole = { latitude: 80, longitude: 0 }
    expect(sunriseOf(pole, nightOf(pole, '2026-12-23'))).toBeNull()
    expect(sunriseOf(pole, nightOf(pole, '2026-06-23'))).toBeNull()
    expect(skyBands(null, nightOf(null, '2026-12-23'))).toEqual([])
  })
})

describe('tonight', () => {
  it('moves on at sunrise', () => {
    const sunrise = sunriseOf(MCDONALD, nightOf(MCDONALD, '2026-12-23'))!
    expect(tonight(MCDONALD, sunrise - 60_000).date).toBe('2026-12-23')
    expect(tonight(MCDONALD, sunrise + 60_000).date).toBe('2026-12-24')
    // and stays there over noon
    expect(tonight(MCDONALD, at('2026-12-24T20:00:00Z')).date).toBe('2026-12-24')
  })
  it('moves on at noon without a sunrise', () => {
    expect(tonight(null, at('2026-12-24T11:00:00Z')).date).toBe('2026-12-23')
    expect(tonight(null, at('2026-12-24T13:00:00Z')).date).toBe('2026-12-24')
  })
})

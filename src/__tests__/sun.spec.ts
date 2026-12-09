import { describe, it, expect } from 'vitest'
import { dayPhase, sunAltitude } from '../utils/sun'

// Reference values from astropy (get_body('sun') transformed to AltAz, 2026-12-09), geometric altitude.
const IAG50 = { latitudeDeg: 51.5605833, longitudeDeg: 9.9443333 }
const MONET_S = { latitudeDeg: -32.375823, longitudeDeg: 20.810808 }

const cases: [string, typeof IAG50, string, number][] = [
  ['iag50', IAG50, '2026-06-21T00:00:00Z', -14.539],
  ['iag50', IAG50, '2026-06-21T10:00:00Z', 57.756],
  ['iag50', IAG50, '2026-06-21T20:30:00Z', -6.054],
  ['iag50', IAG50, '2026-12-21T00:00:00Z', -60.737],
  ['iag50', IAG50, '2026-12-21T11:00:00Z', 14.893],
  ['iag50', IAG50, '2026-12-21T16:30:00Z', -11.073],
  ['iag50', IAG50, '2026-12-09T22:00:00Z', -58.074],
  ['iag50', IAG50, '2026-03-20T04:00:00Z', -13.576],
  ['monets', MONET_S, '2026-06-21T00:00:00Z', -69.941],
  ['monets', MONET_S, '2026-06-21T10:00:00Z', 33.43],
  ['monets', MONET_S, '2026-06-21T20:30:00Z', -60.337],
  ['monets', MONET_S, '2026-12-21T00:00:00Z', -30.581],
  ['monets', MONET_S, '2026-12-21T11:00:00Z', 79.475],
  ['monets', MONET_S, '2026-12-21T16:30:00Z', 13.271],
  ['monets', MONET_S, '2026-12-09T22:00:00Z', -34.304],
  ['monets', MONET_S, '2026-03-20T04:00:00Z', -9.241],
]

describe('sunAltitude', () => {
  it.each(cases)('%s at %s is within 0.1 degrees of astropy', (_site, location, time, expected) => {
    expect(Math.abs(sunAltitude(location, new Date(time)) - expected)).toBeLessThan(0.1)
  })
})

describe('dayPhase', () => {
  it('splits at 0 and -18 degrees', () => {
    expect(dayPhase(30)).toBe('day')
    expect(dayPhase(0.1)).toBe('day')
    expect(dayPhase(0)).toBe('twilight')
    expect(dayPhase(-17.9)).toBe('twilight')
    expect(dayPhase(-18)).toBe('night')
    expect(dayPhase(-60)).toBe('night')
  })
})

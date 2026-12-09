import { gmstDeg, julianDate, type GeoLocation } from '@/utils/astroCoords'

// The sun's altitude at a place, for the day/twilight/night label of a site card. Low-precision
// solar position (Meeus, "Astronomical Algorithms" ch. 25, with the accuracy of about 0.01°), which is
// far more than the label needs. No refraction, the altitude is the geometric one of the sun's centre.

const DEG = Math.PI / 180

export type DayPhase = 'day' | 'twilight' | 'night'

export function sunAltitude(location: GeoLocation, date: Date): number {
  const jd = julianDate(date)
  const T = (jd - 2451545.0) / 36525.0
  const L0 = 280.46646 + 36000.76983 * T
  const M = (357.52911 + 35999.05029 * T) * DEG
  const C =
    (1.914602 - 0.004817 * T) * Math.sin(M) + 0.019993 * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M)
  const omega = (125.04 - 1934.136 * T) * DEG
  const lambda = (L0 + C - 0.00569 - 0.00478 * Math.sin(omega)) * DEG
  const epsilon = (23.439291 - 0.0130042 * T + 0.00256 * Math.cos(omega)) * DEG
  const ra = Math.atan2(Math.cos(epsilon) * Math.sin(lambda), Math.cos(lambda))
  const dec = Math.asin(Math.sin(epsilon) * Math.sin(lambda))
  const hourAngle = (gmstDeg(jd) + location.longitudeDeg) * DEG - ra
  const lat = location.latitudeDeg * DEG
  return Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hourAngle)) / DEG
}

// Day above 0°, twilight down to -18° (astronomical), night below.
export function dayPhase(altitudeDeg: number): DayPhase {
  if (altitudeDeg > 0) return 'day'
  return altitudeDeg > -18 ? 'twilight' : 'night'
}

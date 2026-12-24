// Nights at a telescope for the schedule: from local noon to local noon, and how dark it is in between. UTC times in
// ms, no Vue. See specs/plans/2026-12-24-portal-schedule-in-app.md.

// The portal's coordinates in degrees, east is positive. Null: the portal has none, nights go from noon to noon UTC.
export type Site = { latitude: number; longitude: number } | null
// `date`: the day of the evening at the telescope, `2026-12-23`.
export type Night = { date: string; start: number; end: number }
export type SkyLevel = 'day' | 'civil' | 'nautical' | 'astro' | 'night'
export type Band = { from: number; to: number; level: SkyLevel }

const MINUTE = 60_000
const HOUR = 3_600_000
export const DAY = 24 * HOUR

const offset = (site: Site): number => ((site?.longitude ?? 0) / 15) * HOUR
const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

// The night of an evening's date. Noon is that of the mean sun, at most 17 minutes off.
export function nightOf(site: Site, date: string): Night {
  const start = Date.parse(`${date}T12:00:00Z`) - offset(site)
  return { date, start, end: start + DAY }
}

export const nightAt = (site: Site, t: number): Night => nightOf(site, day(t + offset(site) - DAY / 2))

export const stepDate = (date: string, days: number): string => day(Date.parse(`${date}T12:00:00Z`) + days * DAY)

export const isDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(`${value}T12:00:00Z`)) && stepDate(value, 0) === value

// Altitude of the sun's centre in degrees, without refraction, good to about 0.01 degrees (Astronomical Almanac).
export function sunAltitude(latitude: number, longitude: number, t: number): number {
  const rad = Math.PI / 180
  const n = t / DAY + 2440587.5 - 2451545
  const g = (357.528 + 0.9856003 * n) * rad
  const lambda = (280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad
  const eps = (23.439 - 0.0000004 * n) * rad
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda))
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda))
  const hourAngle = (280.46061837 + 360.98564736629 * n + longitude) * rad - ra
  return Math.asin(Math.sin(latitude * rad) * Math.sin(dec) + Math.cos(latitude * rad) * Math.cos(dec) * Math.cos(hourAngle)) / rad
}

function levelAt(altitude: number): SkyLevel {
  if (altitude > -0.833) return 'day'
  if (altitude > -6) return 'civil'
  if (altitude > -12) return 'nautical'
  return altitude > -18 ? 'astro' : 'night'
}

// Day, the three twilights and night, one after the other from noon to noon, to the minute.
export function skyBands(site: Site, night: Night): Band[] {
  if (!site) return []
  const bands: Band[] = []
  for (let t = night.start; t < night.end; t += MINUTE) {
    const level = levelAt(sunAltitude(site.latitude, site.longitude, t))
    const last = bands[bands.length - 1]
    if (last?.level === level) last.to = t + MINUTE
    else bands.push({ from: t, to: t + MINUTE, level })
  }
  return bands
}

// Null where the sun doesn't rise or doesn't set.
export function sunriseOf(site: Site, night: Night): number | null {
  const bands = skyBands(site, night)
  const last = bands[bands.length - 1]
  return last && bands.length > 1 && last.level === 'day' ? last.from : null
}

// The current or the coming night: it moves on at sunrise, like the portal's (at noon where there is no sunrise).
export function tonight(site: Site, now: number): Night {
  const night = nightAt(site, now)
  const sunrise = sunriseOf(site, night)
  return sunrise !== null && now > sunrise ? nightOf(site, stepDate(night.date, 1)) : night
}

export const nightLabel = (night: Night): string =>
  new Date(`${night.date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

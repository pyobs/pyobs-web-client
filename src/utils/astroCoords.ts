// Approximate RA/Dec (ICRS) <-> Alt/Az transform, for the Telescope page's
// destination preview only ("where does this typed coordinate actually
// point to right now") — NOT used for actual pointing, which the server
// (pyobs-core, via astropy) does authoritatively. `move_radec`'s ra/dec is
// ICRS (see `../pyobs-core/pyobs/modules/telescope/basetelescope.py`, every
// SkyCoord there is `frame="icrs"`/`frame=ICRS`), which is ~J2000 mean
// equator/equinox — precession alone would otherwise misplace the preview
// by ~20 arcmin today, growing with time, so it's included; nutation (~9-17")
// and aberration (~20") are not, both far under this preview's target
// precision. Method: mean sidereal time (IAU 1982 GMST) + IAU 1976
// low-precision precession (Meeus, "Astronomical Algorithms" ch. 11 & 21).
// Verified against astropy's full ICRS<->AltAz transform to within ~0.01°
// across several epochs — see astroCoords.spec.ts.

export type GeoLocation = { longitudeDeg: number; latitudeDeg: number }
export type RaDec = { raDeg: number; decDeg: number }
export type AltAz = { altDeg: number; azDeg: number }

const DEG = Math.PI / 180
const ARCSEC = 1 / 3600

function norm360(deg: number): number {
  const r = deg % 360
  return r < 0 ? r + 360 : r
}

export function julianDate(date: Date): number {
  // Unix epoch (1970-01-01T00:00:00 UTC) is JD 2440587.5 — exact, no
  // Gregorian-calendar arithmetic needed since Date.getTime() is already
  // UTC milliseconds.
  return date.getTime() / 86400000 + 2440587.5
}

// Greenwich Mean Sidereal Time, in degrees (IAU 1982 formula).
export function gmstDeg(jd: number): number {
  const T = (jd - 2451545.0) / 36525.0
  const gmst = 280.46061837 + 360.98564736629 * (jd - 2451545.0) + 0.000387933 * T * T - (T * T * T) / 38710000.0
  return norm360(gmst)
}

type Mat3 = [[number, number, number], [number, number, number], [number, number, number]]

function matMulVec(m: Mat3, v: [number, number, number]): [number, number, number] {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ]
}

function transpose(m: Mat3): Mat3 {
  return [
    [m[0][0], m[1][0], m[2][0]],
    [m[0][1], m[1][1], m[2][1]],
    [m[0][2], m[1][2], m[2][2]],
  ]
}

function rotZ(a: number): Mat3 {
  const c = Math.cos(a)
  const s = Math.sin(a)
  return [
    [c, s, 0],
    [-s, c, 0],
    [0, 0, 1],
  ]
}

function rotY(a: number): Mat3 {
  const c = Math.cos(a)
  const s = Math.sin(a)
  return [
    [c, 0, -s],
    [0, 1, 0],
    [s, 0, c],
  ]
}

function matMul(a: Mat3, b: Mat3): Mat3 {
  const row = (i: 0 | 1 | 2): [number, number, number] => [
    a[i][0] * b[0][0] + a[i][1] * b[1][0] + a[i][2] * b[2][0],
    a[i][0] * b[0][1] + a[i][1] * b[1][1] + a[i][2] * b[2][1],
    a[i][0] * b[0][2] + a[i][1] * b[1][2] + a[i][2] * b[2][2],
  ]
  return [row(0), row(1), row(2)]
}

// Precession matrix mapping a J2000 equatorial unit vector to the mean
// equator/equinox of `jd` (Meeus eq. 21.3). Its transpose is the exact
// inverse (a pure rotation is orthogonal), used for date -> J2000.
function precessionMatrix(jd: number): Mat3 {
  const T = (jd - 2451545.0) / 36525.0
  const zeta = (2306.2181 * T + 0.30188 * T * T + 0.017998 * T ** 3) * ARCSEC * DEG
  const z = (2306.2181 * T + 1.09468 * T * T + 0.018203 * T ** 3) * ARCSEC * DEG
  const theta = (2004.3109 * T - 0.42665 * T * T - 0.041833 * T ** 3) * ARCSEC * DEG
  return matMul(matMul(rotZ(-z), rotY(theta)), rotZ(-zeta))
}

function raDecToVec(raDeg: number, decDeg: number): [number, number, number] {
  const ra = raDeg * DEG
  const dec = decDeg * DEG
  return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)]
}

function vecToRaDec(v: [number, number, number]): RaDec {
  return { raDeg: norm360(Math.atan2(v[1], v[0]) / DEG), decDeg: Math.asin(v[2]) / DEG }
}

// Hour angle + declination -> altitude + azimuth (measured from North,
// through East — the same convention astropy's AltAz frame uses).
function hourAngleDecToAltAz(haDeg: number, decDeg: number, latDeg: number): AltAz {
  const ha = haDeg * DEG
  const dec = decDeg * DEG
  const lat = latDeg * DEG

  const sinAlt = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(ha)
  const alt = Math.asin(sinAlt)
  const cosAlt = Math.cos(alt)

  const sinAz = (-Math.sin(ha) * Math.cos(dec)) / cosAlt
  const cosAz = (Math.sin(dec) - sinAlt * Math.sin(lat)) / (cosAlt * Math.cos(lat))
  const az = norm360(Math.atan2(sinAz, cosAz) / DEG)

  return { altDeg: alt / DEG, azDeg: az }
}

// Inverse of the above — same spherical triangle, Alt/Az and HA/Dec swapped.
function altAzToHourAngleDec(altDeg: number, azDeg: number, latDeg: number): { haDeg: number; decDeg: number } {
  const alt = altDeg * DEG
  const az = azDeg * DEG
  const lat = latDeg * DEG

  const sinDec = Math.sin(alt) * Math.sin(lat) + Math.cos(alt) * Math.cos(lat) * Math.cos(az)
  const dec = Math.asin(sinDec)
  const cosDec = Math.cos(dec)

  const sinHa = (-Math.sin(az) * Math.cos(alt)) / cosDec
  const cosHa = (Math.sin(alt) - sinDec * Math.sin(lat)) / (cosDec * Math.cos(lat))
  const ha = norm360(Math.atan2(sinHa, cosHa) / DEG)

  return { haDeg: ha, decDeg: dec / DEG }
}

export function raDecToAltAz(raDec: RaDec, location: GeoLocation, date: Date): AltAz {
  const jd = julianDate(date)
  const dateVec = matMulVec(precessionMatrix(jd), raDecToVec(raDec.raDeg, raDec.decDeg))
  const { raDeg: raOfDate, decDeg: decOfDate } = vecToRaDec(dateVec)

  const lst = norm360(gmstDeg(jd) + location.longitudeDeg)
  const ha = norm360(lst - raOfDate)

  return hourAngleDecToAltAz(ha, decOfDate, location.latitudeDeg)
}

export function altAzToRaDec(altAz: AltAz, location: GeoLocation, date: Date): RaDec {
  const jd = julianDate(date)
  const { haDeg, decDeg: decOfDate } = altAzToHourAngleDec(altAz.altDeg, altAz.azDeg, location.latitudeDeg)

  const lst = norm360(gmstDeg(jd) + location.longitudeDeg)
  const raOfDate = norm360(lst - haDeg)

  const j2000Vec = matMulVec(transpose(precessionMatrix(jd)), raDecToVec(raOfDate, decOfDate))
  return vecToRaDec(j2000Vec)
}

// ── Sexagesimal display formatting — for curated status rows (mockup's
// "RA / Dec: 05h 35m 17s / -05° 23'"), not used by any of the transform math
// above. RA in hours (0-24h wrap), Dec in signed degrees/arcminutes.

export function formatRaSexagesimal(raDeg: number): string {
  // Round to the nearest second first, in total seconds, then decompose —
  // avoids a rounded 59.6s displaying as "60s" instead of carrying into the
  // next minute (and a rounded 59m59.6s carrying into the next hour, wrapping
  // 24h back to 0h).
  const totalSeconds = Math.round((norm360(raDeg) / 15) * 3600) % 86400
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = totalSeconds % 60
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`
}

export function formatDecSexagesimal(decDeg: number): string {
  const sign = decDeg < 0 ? '-' : '+'
  // Round to the nearest arcminute first, in total arcminutes, so 59.6' on a
  // degree carries correctly instead of displaying "60'".
  const totalMinutes = Math.round(Math.abs(decDeg) * 60)
  const d = Math.floor(totalMinutes / 60)
  const m = totalMinutes % 60
  return `${sign}${String(d).padStart(2, '0')}° ${String(m).padStart(2, '0')}'`
}

// ── Sexagesimal input parsing — the inverse direction, for the RA/Dec move
// fields (see #36). Permissive on purpose (':' or whitespace as the field
// separator, optional h/m/s or °/'/" suffixes stripped, not required) —
// matches how people actually type coordinates, not a strict mirror of the
// format functions' own display punctuation.
function parseSexagesimalParts(text: string): number[] | null {
  const cleaned = text.trim().replace(/[hms°'"]/gi, ' ')
  const parts = cleaned.split(/[\s:]+/).filter((p) => p.length > 0)
  if (parts.length === 0) return null
  const nums = parts.map(Number)
  return nums.some((n) => !Number.isFinite(n)) ? null : nums
}

// A single bare number is ambiguous between "hours" (RA's own customary unit)
// and "decimal degrees" (this app's move_radec wire unit, and what #35's
// Simbad lookup fills in) — treated as already-degrees, matching this field's
// pre-existing plain-number behavior; only an actual multi-part sexagesimal
// value (h:m:s) is treated as hours and converted to degrees.
export function parseRaSexagesimal(text: string): number | null {
  const parts = parseSexagesimalParts(text)
  if (!parts) return null
  if (parts.length === 1) return norm360(parts[0]!)
  const [h, m = 0, s = 0] = parts
  const magnitude = Math.abs(h!) + m! / 60 + s! / 3600
  return norm360((h! < 0 ? -magnitude : magnitude) * 15)
}

export function parseDecSexagesimal(text: string): number | null {
  const parts = parseSexagesimalParts(text)
  if (!parts) return null
  if (parts.length === 1) return parts[0]!
  const [d, m = 0, s = 0] = parts
  const magnitude = Math.abs(d!) + m! / 60 + s! / 3600
  // Distinguishes -0 from 0 so "-00:30:00" (a valid, common near-equator Dec
  // typo-adjacent case) still parses as negative — Math.abs/sign alone would
  // otherwise lose the sign entirely once d is 0.
  return Object.is(d, -0) || d! < 0 ? -magnitude : magnitude
}

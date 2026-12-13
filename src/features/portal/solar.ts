import { shortClass } from './targetForm'

// Where a solar target is on the Sun, for the SDO preview: the same maths as the portal's task editor. No Vue.

// Apparent solar radius in arcsec; in SDO's 1024 px images it spans about 450 px.
export const R_SUN_ARCSEC = 960
export const SDO_SIZE = 1024
export const SDO_RADIUS_PX = 450

export const SDO_CHANNELS: { value: string; label: string }[] = [
  { value: '0171', label: 'AIA 171 Å (corona)' },
  { value: '0304', label: 'AIA 304 Å (chromosphere)' },
  { value: '0193', label: 'AIA 193 Å (corona)' },
  { value: '0211', label: 'AIA 211 Å (active regions)' },
  { value: '0131', label: 'AIA 131 Å (flares)' },
  { value: 'HMIIF', label: 'HMI Intensitygram' },
  { value: 'HMIB', label: 'HMI Magnetogram' },
]
export const DEFAULT_CHANNEL = '0171'
export const sdoUrl = (channel: string): string => `https://sdo.gsfc.nasa.gov/assets/img/latest/latest_${SDO_SIZE}_${channel}.jpg`

// Offset from the disk centre in arcsec: solar north up, solar west right (helioprojective cartesian).
export type SolarOffset = { tx: number; ty: number }

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

// The offset of a target, or null when it is not a solar target or the numbers are not there (yet).
// HelioprojectiveTarget has tx and ty in arcsec; HeliocentricPolarTarget has mu = cos(heliocentric angle) and the
// position angle psi in radians, converted like pyobs-core's coordinates().
export function solarOffsetOf(target: Record<string, unknown> | null | undefined): SolarOffset | null {
  if (!target || typeof target.class !== 'string') return null
  const type = shortClass(target.class)
  if (type === 'HelioprojectiveTarget') return finite(target.tx) && finite(target.ty) ? { tx: target.tx, ty: target.ty } : null
  if (type === 'HeliocentricPolarTarget') {
    const { mu, psi } = target
    if (!finite(mu) || !finite(psi) || mu < -1 || mu > 1) return null
    const dOverR = 1 / Math.sin((R_SUN_ARCSEC / 3600) * (Math.PI / 180))
    const theta = Math.atan(Math.sin(Math.acos(mu)) / (dOverR - mu)) * (180 / Math.PI) * 3600
    return { tx: -theta * Math.sin(psi), ty: theta * Math.cos(psi) }
  }
  return null
}

// The marker in image pixels (0 to 1024, y down).
export function markerAt(o: SolarOffset): { x: number; y: number } {
  const scale = SDO_RADIUS_PX / R_SUN_ARCSEC
  return { x: SDO_SIZE / 2 + scale * o.tx, y: SDO_SIZE / 2 - scale * o.ty }
}

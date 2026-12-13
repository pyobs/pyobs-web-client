// A still image of the sky around a target, for the New task and task pages: the portal shows an interactive Aladin Lite
// there, which needs a remote script. This is only an image from CDS's hips2fits service (the same DSS2 colour survey as
// the portal), centred on the target, north up, east left. No Vue.

export const SKY_SURVEY = 'CDS/P/DSS2/color'
export const SKY_PIXELS = 512
// Field of view in degrees; the portal opens at 0.25.
export const SKY_FIELDS: { value: number; label: string }[] = [
  { value: 0.05, label: '3′' },
  { value: 0.1, label: '6′' },
  { value: 0.25, label: '15′' },
  { value: 0.5, label: '30′' },
  { value: 1, label: '1°' },
]
export const DEFAULT_FIELD = 0.25

// The address of the image, or null for a position that is not on the sky. Only the position, field and survey go out.
export function skyUrl(ra: number, dec: number, fov: number = DEFAULT_FIELD): string | null {
  if (![ra, dec, fov].every(Number.isFinite) || dec < -90 || dec > 90 || fov <= 0 || fov > 10) return null
  const wrapped = ra >= 0 && ra < 360 ? ra : ((ra % 360) + 360) % 360
  const q = new URLSearchParams({
    hips: SKY_SURVEY,
    width: String(SKY_PIXELS),
    height: String(SKY_PIXELS),
    fov: String(fov),
    projection: 'TAN',
    coordsys: 'icrs',
    rotation_angle: '0',
    ra: String(wrapped),
    dec: String(dec),
    format: 'jpg',
  })
  return `https://alasky.cds.unistra.fr/hips-image-services/hips2fits?${q.toString()}`
}

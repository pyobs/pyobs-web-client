import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, ref, type App } from 'vue'
import SunImage from '../components/portal/SunImage.vue'
import { markerAt, sdoUrl, solarOffsetOf } from '../features/portal/solar'

const P = 'pyobs.robotic.scheduler.targets.'

describe('solarOffsetOf', () => {
  it('takes tx and ty of a helioprojective target', () => {
    expect(solarOffsetOf({ class: `${P}HelioprojectiveTarget`, tx: -120, ty: 300 })).toEqual({ tx: -120, ty: 300 })
  })
  it('is null for other targets and for numbers that are not there', () => {
    expect(solarOffsetOf(null)).toBeNull()
    expect(solarOffsetOf({ class: `${P}SiderealTarget`, ra: 1, dec: 2 })).toBeNull()
    expect(solarOffsetOf({ class: `${P}HelioprojectiveTarget`, tx: 'a', ty: 1 })).toBeNull()
    expect(solarOffsetOf({ class: `${P}HelioprojectiveTarget`, tx: 1 })).toBeNull()
    expect(solarOffsetOf({ class: `${P}HeliocentricPolarTarget`, mu: 2, psi: 0 })).toBeNull()
  })
  it('converts the polar target like pyobs-core: the centre for mu 1, near the limb for small mu', () => {
    const centre = solarOffsetOf({ class: `${P}HeliocentricPolarTarget`, mu: 1, psi: 0.5 })!
    expect(Math.hypot(centre.tx, centre.ty)).toBeLessThan(1e-6)
    const limb = solarOffsetOf({ class: `${P}HeliocentricPolarTarget`, mu: 0.01, psi: 0 })!
    expect(limb.tx).toBeCloseTo(0, 6)
    expect(limb.ty).toBeGreaterThan(900)
    expect(limb.ty).toBeLessThan(961)
    // psi = 90 deg (position angle, east of north) puts it on the east side (left), so tx is negative, like the portal.
    const side = solarOffsetOf({ class: `${P}HeliocentricPolarTarget`, mu: 0.5, psi: Math.PI / 2 })!
    expect(side.tx).toBeLessThan(0)
    expect(side.ty).toBeCloseTo(0, 6)
  })
})

describe('markerAt', () => {
  it('puts the centre in the middle, north up and west right', () => {
    expect(markerAt({ tx: 0, ty: 0 })).toEqual({ x: 512, y: 512 })
    const m = markerAt({ tx: 960, ty: 960 })
    expect(m.x).toBeCloseTo(962)
    expect(m.y).toBeCloseTo(62)
  })
  it('builds the image address from the channel', () => {
    expect(sdoUrl('0304')).toBe('https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_0304.jpg')
  })
})

let app: App | null = null
let host: HTMLElement | null = null
afterEach(() => {
  app?.unmount()
  host?.remove()
  app = null
})
const later = (ms = 20) => new Promise((r) => setTimeout(r, ms))

describe('SunImage card', () => {
  it('loads no image while closed, shows it with the marker when opened, and follows channel and offset', async () => {
    const offset = ref({ tx: 0, ty: 0 })
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(SunImage, { offset: offset.value, testid: 's' }) })
    app.mount(host)
    const q = (s: string) => host!.querySelector(s) as HTMLElement | null
    expect(q('[data-testid="s-image"]')).toBeNull()
    q('[data-testid="s-toggle"]')!.click()
    await later()
    expect(q('[data-testid="s-image"]')!.getAttribute('href')).toContain('latest_1024_0171.jpg')
    expect(q('[data-testid="s-marker"] circle')!.getAttribute('cx')).toBe('512')
    const select = q('[data-testid="s-channel"]') as HTMLSelectElement
    select.value = '0304'
    select.dispatchEvent(new Event('change'))
    await later()
    expect(q('[data-testid="s-image"]')!.getAttribute('href')).toContain('0304')
    offset.value = { tx: 960, ty: 0 }
    await later()
    expect(Number(q('[data-testid="s-marker"] circle')!.getAttribute('cx'))).toBeCloseTo(962)
    offset.value = { tx: 5000, ty: 0 }
    await later()
    expect(q('[data-testid="s-marker"]')).toBeNull()
    expect(host.textContent).toContain('outside the image')
  })
})

import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, ref, type App } from 'vue'
import SkyImage from '../components/portal/SkyImage.vue'
import { skyUrl } from '../features/portal/sky'

describe('skyUrl', () => {
  it('asks hips2fits for DSS2 colour around the position, north up', () => {
    const u = new URL(skyUrl(10.68, 41.27)!)
    expect(u.origin + u.pathname).toBe('https://alasky.cds.unistra.fr/hips-image-services/hips2fits')
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ hips: 'CDS/P/DSS2/color', ra: '10.68', dec: '41.27', fov: '0.25', projection: 'TAN', rotation_angle: '0', format: 'jpg' })
  })
  it('wraps the right ascension and refuses what is not on the sky', () => {
    expect(new URL(skyUrl(-10, 0)!).searchParams.get('ra')).toBe('350')
    expect(new URL(skyUrl(370, 0)!).searchParams.get('ra')).toBe('10')
    expect(skyUrl(10, 91)).toBeNull()
    expect(skyUrl(10, -91)).toBeNull()
    expect(skyUrl(NaN, 0)).toBeNull()
    expect(skyUrl(10, 0, 0)).toBeNull()
    expect(skyUrl(10, 0, 50)).toBeNull()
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

function mountCard(ra: number, dec: number) {
  const pos = ref({ ra, dec })
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(SkyImage, { ra: pos.value.ra, dec: pos.value.dec, testid: 'k', debounceMs: 30 }) })
  app.mount(host)
  return { pos, q: (s: string) => host!.querySelector(s) as HTMLElement | null }
}

describe('SkyImage card', () => {
  it('requests no image while closed, then shows it with the reticle', async () => {
    const { q } = mountCard(10.68, 41.27)
    expect(q('[data-testid="k-image"]')).toBeNull()
    q('[data-testid="k-toggle"]')!.click()
    await later()
    expect(q('[data-testid="k-image"]')!.getAttribute('href')).toContain('ra=10.68')
    expect(q('[data-testid="k-reticle"]')).not.toBeNull()
  })

  it('follows a changed position only after a pause and a changed field of view at once', async () => {
    const { q, pos } = mountCard(10, 20)
    q('[data-testid="k-toggle"]')!.click()
    await later()
    pos.value = { ra: 11, dec: 21 }
    await later(5)
    expect(q('[data-testid="k-image"]')!.getAttribute('href')).toContain('ra=10&')
    await later(60)
    expect(q('[data-testid="k-image"]')!.getAttribute('href')).toContain('ra=11&')
    const select = q('[data-testid="k-field"]') as HTMLSelectElement
    select.value = '1'
    select.dispatchEvent(new Event('change'))
    await later()
    expect(q('[data-testid="k-image"]')!.getAttribute('href')).toContain('fov=1&')
  })

  it('says so for a position off the sky and when the image fails', async () => {
    const off = mountCard(10, 95)
    off.q('[data-testid="k-toggle"]')!.click()
    await later()
    expect(off.q('[data-testid="k-needs"]')).not.toBeNull()
    app?.unmount()
    host?.remove()
    const ok = mountCard(10, 20)
    ok.q('[data-testid="k-toggle"]')!.click()
    await later()
    ok.q('[data-testid="k-image"]')!.dispatchEvent(new Event('error'))
    await later()
    expect(ok.q('[data-testid="k-failed"]')).not.toBeNull()
  })
})

import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'
import SvgChart from '../components/SvgChart.vue'
import VisibilityPlot from '../components/portal/VisibilityPlot.vue'
import type { PortalAdapter, PortalRequest } from '../features/portal/adapter'
import type { ChartSpec } from '../utils/chart'
import { positionOf } from '../features/portal/visibility'

const night = {
  times_utc: ['2026-12-11T17:00:00', '2026-12-11T18:00:00', '2026-12-11T19:00:00'],
  elevation_deg: [10, 20, 30],
  moon_elevation_deg: [-5, 5, 15],
  moon_distance_deg: [90, 91, 92],
  twilight_evening_utc: '2026-12-11T17:30:00',
  twilight_morning_utc: '2026-12-11T18:30:00',
}
const year = { dates: ['2026-01-15', '2026-02-15', '2026-03-15'], elevation_deg: [40, null, 55.5] }

let app: App | null = null
let host: HTMLElement | null = null
afterEach(() => {
  app?.unmount()
  host?.remove()
  app = null
})
const later = (ms = 20) => new Promise((r) => setTimeout(r, ms))
const click = async (el: Element | null) => {
  ;(el as HTMLElement).click()
  await later()
}

function mountPlot(answer: (o?: PortalRequest) => { status: number; data: unknown }, ra: number | null = 10, dec: number | null = 20) {
  const calls: PortalRequest[] = []
  const api: PortalAdapter = {
    signedIn: () => true,
    request: async (_path, options) => {
      calls.push(options ?? {})
      const { status, data } = answer(options)
      return { status, data, available: true }
    },
  }
  const position = ref({ ra, dec })
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(VisibilityPlot, { ra: position.value.ra, dec: position.value.dec, getApi: async () => api, testid: 'v', debounceMs: 0 }) })
  app.mount(host)
  const q = (s: string) => host!.querySelector(s) as HTMLElement
  return { q, calls, position, el: host }
}

describe('positionOf', () => {
  it('takes degrees only', () => {
    expect(positionOf({ class: 'x', ra: 10, dec: -5 })).toEqual({ ra: 10, dec: -5 })
    expect(positionOf({ class: 'x', ra: '10:00', dec: 5 })).toBeNull()
    expect(positionOf({ class: 'x', tx: 1, ty: 2 })).toBeNull()
    expect(positionOf(null)).toBeNull()
  })
})

describe('VisibilityPlot', () => {
  it('asks nothing while closed, then once for the position, and draws both charts', async () => {
    const { q, calls } = mountPlot(() => ({ status: 200, data: { night, year } }))
    await later()
    expect(calls).toHaveLength(0)
    await click(q('[data-testid="v-toggle"]'))
    expect(calls).toHaveLength(1)
    expect(calls[0]!.params).toEqual({ ra: '10', dec: '20' })
    expect(q('[data-testid="v-night"] path')).not.toBeNull()
    expect(q('[data-testid="v-year"] path')).not.toBeNull()
    await click(q('[data-testid="v-toggle"]'))
    await click(q('[data-testid="v-toggle"]'))
    expect(calls).toHaveLength(1)
  })

  it('asks again when the position changes, and drops an old answer', async () => {
    const { q, calls, position } = mountPlot(() => ({ status: 200, data: { night, year } }))
    await click(q('[data-testid="v-toggle"]'))
    position.value = { ra: 11, dec: 20 }
    await later(50)
    expect(calls.map((c) => c.params?.ra)).toEqual(['10', '11'])
    expect(q('[data-testid="v-night"]')).not.toBeNull()
  })

  it('says what the portal said when it has no site', async () => {
    const { q } = mountPlot(() => ({ status: 400, data: { error: 'Observatory site coordinates not configured (SITE_LATITUDE / SITE_LONGITUDE).' } }))
    await click(q('[data-testid="v-toggle"]'))
    expect(q('[data-testid="v-error"]').textContent).toContain('site coordinates not configured')
    expect(q('[data-testid="v-night"]')).toBeNull()
  })

  it('says so when the answer is not usable, and when there is no position', async () => {
    const bad = mountPlot(() => ({ status: 200, data: { night: {} } }))
    await click(bad.q('[data-testid="v-toggle"]'))
    expect(bad.q('[data-testid="v-error"]')).not.toBeNull()
    app?.unmount()
    host?.remove()
    const none = mountPlot(() => ({ status: 200, data: {} }), null, null)
    await click(none.q('[data-testid="v-toggle"]'))
    expect(none.q('[data-testid="v-needs"]')).not.toBeNull()
    expect(none.calls).toHaveLength(0)
  })
})

describe('SvgChart', () => {
  const spec: ChartSpec = {
    xDomain: [0, 100],
    xTicks: [{ v: 0, label: 'a' }],
    yDomain: [0, 90],
    yTicks: [{ v: 0, label: '0°' }],
    series: [{ name: 'Elevation', color: 'red', x: [0, 50, 100], y: [10, 20, 30], unit: '°' }],
    bands: [],
    marks: [],
    formatX: (x) => `t${x}`,
  }
  it('reads the values at the place that is tapped, keeps them after a tap, not when the mouse leaves', async () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(SvgChart, { spec, title: 'chart', testid: 'c' }) })
    app.mount(host)
    expect(host.querySelector('[data-testid="c-readout"]')!.textContent).toContain('Tap the chart')
    const svg = host.querySelector('svg')!
    // The chart is 320 wide here (jsdom has no layout): the plot runs from 30 to 282, so 156 is its middle.
    svg.dispatchEvent(new MouseEvent('pointermove', { clientX: 156, bubbles: true }))
    await nextTick()
    expect(host.querySelector('[data-testid="c-readout"]')!.textContent).toContain('t50')
    expect(host.querySelector('[data-testid="c-readout"]')!.textContent).toContain('20.0°')
    expect(host.querySelector('[data-testid="chart-cursor"]')).not.toBeNull()
    const leave = (pointerType: string) => svg.dispatchEvent(Object.assign(new MouseEvent('pointerleave'), { pointerType }))
    leave('touch')
    await nextTick()
    expect(host.querySelector('[data-testid="chart-cursor"]')).not.toBeNull()
    leave('mouse')
    await nextTick()
    expect(host.querySelector('[data-testid="chart-cursor"]')).toBeNull()
  })
})

import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, ref, type App } from 'vue'
import MeritPlotCard from '../components/portal/MeritPlot.vue'
import type { PortalAdapter, PortalRequest } from '../features/portal/adapter'
import { fetchMeritPlot } from '../features/portal/api'
import { layoutChart, stepPoints } from '../features/portal/chart'
import { blockedBands, bodyOfTask, meritSpec, parseMeritPlot, plotWarnings } from '../features/portal/meritPlot'
import { blankNewTask, plotBody } from '../features/portal/newTask'
import { parseTask } from '../features/portal/api'

const times = ['2026-12-11T17:00:00', '2026-12-11T18:00:00', '2026-12-11T19:00:00', '2026-12-11T20:00:00']
const plot = {
  times_utc: times,
  twilight_evening_utc: '2026-12-11T17:30:00',
  twilight_morning_utc: '2026-12-11T19:30:00',
  constraints: [{ name: 'Airmass', values: [false, true, true, false] }],
  merits: [{ name: 'Priority', values: [0.5, 0.5, 0.25, 0], error: 'boom' }],
  combined: [0, 0.5, 0.25, 0],
}

describe('parseMeritPlot', () => {
  it('reads the answer, times without a zone as UTC', () => {
    const p = parseMeritPlot(plot)!
    expect(p.times[0]).toBe(Date.parse('2026-12-11T17:00:00Z'))
    expect(p.constraints[0]).toEqual({ name: 'Airmass', values: [false, true, true, false], error: '' })
    expect(plotWarnings(p)).toEqual(['Priority: boom'])
  })
  it('rejects what does not fit', () => {
    expect(parseMeritPlot(null)).toBeNull()
    expect(parseMeritPlot({ ...plot, combined: [1] })).toBeNull()
    expect(parseMeritPlot({ ...plot, constraints: [{ name: 'A', values: [1, 0, 1, 0] }] })).toBeNull()
    expect(parseMeritPlot({ ...plot, merits: [{ name: 'M', values: [0, 0, 0] }] })).toBeNull()
    expect(parseMeritPlot({ ...plot, twilight_morning_utc: 'late' })).toBeNull()
  })
})

describe('the chart', () => {
  it('holds a value until the next for a step line', () => {
    expect(stepPoints([0, 1, 2], [0, 1, null])).toEqual({ xs: [0, 1, 1, 2, 2], ys: [0, 0, 1, 1, null] })
  })
  it('marks where the combined value is 0, also at the end', () => {
    const t = [0, 1, 2, 3]
    expect(blockedBands(t, [0, 1, 0, 0], 'x')).toEqual([{ x0: 0, x1: 1, fill: 'x' }, { x0: 2, x1: 3, fill: 'x' }])
    expect(blockedBands(t, [1, 1, 1, 1], 'x')).toEqual([])
  })
  it('draws the constraints as steps, the merits and the combined value, with the dark time and the blocked time', () => {
    const p = parseMeritPlot(plot)!
    const spec = meritSpec(p, Date.parse('2026-12-11T18:30:00Z'))
    expect(spec.series.map((s) => s.name)).toEqual(['Airmass', 'Priority', 'Combined'])
    expect(spec.bands).toHaveLength(3)
    const l = layoutChart(spec, 300, 200)
    expect(l.lines).toHaveLength(3)
    expect(l.lines[0]!.d.split('L').length).toBeGreaterThan(l.lines[1]!.d.split('L').length)
    expect(l.marks).toHaveLength(1)
  })
})

describe('bodies', () => {
  const task = parseTask({ id: 'T1', name: 'N', project: 'P', duration: 60, priority: 1, active: true, constraints: [], merits: [], target: null, script: { class: 'x' }, updated_at: '2026-12-11T10:00:00Z' })!
  it('sends the fields the portal editor sends, not the read-only ones', () => {
    expect(Object.keys(bodyOfTask(task)).sort()).toEqual(['active', 'constraints', 'duration', 'id', 'merits', 'name', 'priority', 'project', 'script', 'target'])
  })
  it('makes a body from the drafts only with a script and a finished target', () => {
    const parts = { constraints: [], merits: [], target: null as null | undefined, script: { class: 'x' } as Record<string, unknown> | null }
    expect(plotBody(blankNewTask(), { ...parts, script: null })).toBeNull()
    expect(plotBody(blankNewTask(), { ...parts, target: undefined })).toBeNull()
    expect(plotBody(blankNewTask('MON'), parts)).toMatchObject({ id: 'new', name: 'new', project: 'MON', duration: 60, priority: 1, active: false, target: null })
    expect(plotBody({ ...blankNewTask('MON'), id: 'T9', minutes: '2' }, parts)).toMatchObject({ id: 'T9', duration: 120 })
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
const click = async (el: Element | null) => {
  ;(el as HTMLElement).click()
  await later()
}

function mountCard(answer: (o?: PortalRequest) => { status: number; data: unknown }, body: Record<string, unknown> | null = { id: 'T1' }) {
  const calls: PortalRequest[] = []
  const api: PortalAdapter = {
    signedIn: () => true,
    request: async (_p, options) => {
      calls.push(options ?? {})
      const { status, data } = answer(options)
      return { status, data, available: true }
    },
  }
  const current = ref(body)
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(MeritPlotCard, { body: current.value, getApi: async () => api, testid: 'm', debounceMs: 0, hint: 'Hint.' }) })
  app.mount(host)
  const q = (s: string) => host!.querySelector(s) as HTMLElement
  return { q, calls, current }
}

describe('MeritPlot card', () => {
  it('asks nothing while closed, posts the body once when opened, and draws', async () => {
    const { q, calls } = mountCard(() => ({ status: 200, data: plot }))
    await later()
    expect(calls).toHaveLength(0)
    await click(q('[data-testid="m-toggle"]'))
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ method: 'POST', body: { id: 'T1' }, timeoutMs: 60_000 })
    expect(q('[data-testid="m-chart"] path')).not.toBeNull()
    expect(q('[data-testid="m-warnings"]').textContent).toContain('Priority: boom')
    await click(q('[data-testid="m-toggle"]'))
    await click(q('[data-testid="m-toggle"]'))
    expect(calls).toHaveLength(1)
  })

  it('asks again when the body changes', async () => {
    const { q, calls, current } = mountCard(() => ({ status: 200, data: plot }))
    await click(q('[data-testid="m-toggle"]'))
    current.value = { id: 'T2' }
    await later(50)
    expect(calls.map((c) => (c.body as { id: string }).id)).toEqual(['T1', 'T2'])
  })

  it('shows the portal message for a task it cannot plot, and says when there is nothing to plot', async () => {
    const bad = mountCard(() => ({ status: 400, data: { error: 'Observatory site coordinates not configured.' } }))
    await click(bad.q('[data-testid="m-toggle"]'))
    expect(bad.q('[data-testid="m-error"]').textContent).toContain('site coordinates')
    app?.unmount()
    host?.remove()
    const none = mountCard(() => ({ status: 200, data: plot }), null)
    await click(none.q('[data-testid="m-toggle"]'))
    expect(none.q('[data-testid="m-needs"]')).not.toBeNull()
    expect(none.calls).toHaveLength(0)
  })

  it('reads the answer through the api function', async () => {
    const api: PortalAdapter = { signedIn: () => true, request: async () => ({ status: 200, data: plot, available: true }) }
    expect(await fetchMeritPlot(api, {})).toMatchObject({ ok: true })
  })
})

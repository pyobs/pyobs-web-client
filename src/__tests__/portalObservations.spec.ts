import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import TaskObservations from '../components/portal/TaskObservations.vue'
import type { PortalAdapter, PortalRequest } from '../features/portal/adapter'
import { cancelObservation, fetchFrames, listObservations } from '../features/portal/api'
import { byStart, formatUtc, framesText, lastPage, parseFrames, parseObservation, parseObservationPage, safeUrl, stateLabel, stateTone } from '../features/portal/observations'

const row = (id: number, start: string, state = 'completed', extra: object = {}) => ({
  id, task: 'T1', start, end: start.replace('T01', 'T02'), state, target: { name: `M${id}` }, obsnum: null, priority: 1.5, archive_url: null, ...extra,
})

describe('parsing', () => {
  it('reads an observation and leaves out what does not fit', () => {
    expect(parseObservation(row(3, '2026-12-11T01:00:00Z'))).toMatchObject({ id: 3, state: 'completed', target: 'M3', priority: 1.5, archiveUrl: null })
    expect(parseObservation(row(3, 'soon'))).toBeNull()
    expect(parseObservation({ ...row(3, '2026-12-11T01:00:00Z'), id: 'x' })).toBeNull()
    expect(parseObservation({ ...row(3, '2026-12-11T01:00:00Z'), target: null })?.target).toBe('')
    // Older portals have no reason.
    expect(parseObservation(row(3, '2026-12-11T01:00:00Z', 'failed'))?.failureReason).toBeNull()
    expect(parseObservation(row(3, '2026-12-11T01:00:00Z', 'failed', { failure_reason: 5 }))?.failureReason).toBeNull()
    expect(parseObservation(row(3, '2026-12-11T01:00:00Z', 'failed', { failure_reason: 'Bad weather' }))?.failureReason).toBe('Bad weather')
  })
  it('only takes a web address for the archive', () => {
    expect(safeUrl('https://archive.example/o/3')).toBe('https://archive.example/o/3')
    expect(safeUrl('javascript:alert(1)')).toBeNull()
    expect(safeUrl(5)).toBeNull()
    expect(parseObservation(row(1, '2026-12-11T01:00:00Z', 'completed', { archive_url: 'javascript:x' }))?.archiveUrl).toBeNull()
  })
  it('reads a page and counts the rows as sent', () => {
    const page = parseObservationPage({ count: 600, next: 'https://x/?page=2', previous: null, results: [row(1, '2026-12-11T01:00:00Z'), { bad: true }] })!
    expect(page).toMatchObject({ count: 600, size: 2, hasNext: true, hasPrevious: false })
    expect(page.observations).toHaveLength(1)
    expect(parseObservationPage({ results: [] })).toBeNull()
  })
  it('finds the last page and sorts', () => {
    expect(lastPage(1200, 500)).toBe(3)
    expect(lastPage(0, 0)).toBe(1)
    const list = ['2026-12-11T03:00:00Z', '2026-12-11T01:00:00Z'].map((s, i) => parseObservation(row(i, s))!)
    expect(byStart(list, true).map((o) => o.id)).toEqual([0, 1])
    expect(byStart(list, false).map((o) => o.id)).toEqual([1, 0])
  })
  it('formats time in UTC and states', () => {
    expect(formatUtc(Date.parse('2026-12-11T01:05:59Z'))).toBe('2026-12-11 01:05 UTC')
    expect(stateLabel('in_progress')).toBe('in progress')
    expect(stateTone('failed')).toBe('danger')
    expect(stateTone('new')).toBe('secondary')
  })
  it('reads the frame check', () => {
    expect(framesText(parseFrames({ count: 1, reduced: false })!)).toBe('1 frame, raw only')
    expect(framesText(parseFrames({ count: 4, reduced: true })!)).toBe('4 frames, reduced')
    expect(parseFrames({ status: 'unavailable' })).toEqual({ status: 'unavailable' })
    expect(parseFrames({})).toBeNull()
  })
})

const adapter = (answers: Record<string, (o?: PortalRequest) => { status: number; data: unknown }>) => {
  const calls: { path: string; options?: PortalRequest }[] = []
  const api: PortalAdapter = {
    signedIn: () => true,
    request: async (path, options) => {
      calls.push({ path, options })
      const a = answers[`${options?.method ?? 'GET'} ${path}`]
      const { status, data } = a ? a(options) : { status: 404, data: null }
      return { status, data, available: true }
    },
  }
  return { api, calls }
}

describe('api', () => {
  it('asks for the states of a task, and for what is not over', async () => {
    const { api, calls } = adapter({ 'GET observations/': () => ({ status: 200, data: { count: 0, results: [] } }) })
    await listObservations(api, 'T1', ['pending', 'in_progress'], { page: 2, endAfter: '2026-12-11T00:00:00.000Z' })
    expect(calls[0]!.options?.params).toEqual({ task: 'T1', state: 'pending,in_progress', page: '2', end_after: '2026-12-11T00:00:00.000Z' })
  })
  it('cancels with a post and reports a 409 as such', async () => {
    const { api } = adapter({ 'POST observations/5/cancel/': () => ({ status: 409, data: { detail: 'Only pending', state: 'in_progress' } }) })
    expect(await cancelObservation(api, 5)).toEqual({ ok: false, error: { kind: 'server', status: 409 } })
  })
  it('reads the frames', async () => {
    const { api } = adapter({ 'GET observations/5/frames/': () => ({ status: 200, data: { count: 2, reduced: true } }) })
    expect(await fetchFrames(api, 5)).toEqual({ ok: true, value: { status: 'ok', count: 2, reduced: true } })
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
const click = async (el: Element | null | undefined) => {
  ;(el as HTMLElement).click()
  await later()
}

function mount(answers: Parameters<typeof adapter>[0]) {
  const { api, calls } = adapter(answers)
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(TaskObservations, { task: 'T1', getApi: async () => api, testid: 'o' }) })
  app.mount(host)
  const q = (s: string) => host!.querySelector(s) as HTMLElement
  const all = (s: string) => [...host!.querySelectorAll(s)] as HTMLElement[]
  return { q, all, calls, el: host }
}

const pending = row(7, '2099-01-01T01:00:00Z', 'pending')
const running = row(8, '2098-01-01T01:00:00Z', 'in_progress')

describe('TaskObservations', () => {
  it('shows the schedule, soonest first, and nothing in the history before it is opened', async () => {
    const { all, calls } = mount({ 'GET observations/': () => ({ status: 200, data: { count: 2, results: [pending, running] } }) })
    await later()
    expect(all('[data-testid="o-row"]').map((r) => r.textContent)).toEqual([expect.stringContaining('M8'), expect.stringContaining('M7')])
    expect(calls).toHaveLength(1)
    expect(calls[0]!.options?.params?.state).toBe('pending,in_progress')
    expect(calls[0]!.options?.params?.end_after).toBeDefined()
  })

  it('cancels only after a confirmation, once, then reads the schedule again', async () => {
    let state = 'pending'
    const { q, all, calls } = mount({
      'GET observations/': () => ({ status: 200, data: { count: 1, results: [{ ...pending, state }] } }),
      'POST observations/7/cancel/': () => {
        state = 'canceled'
        return { status: 200, data: { ...pending, state } }
      },
    })
    await later()
    expect(all('[data-testid="o-cancel"]')).toHaveLength(1)
    await click(q('[data-testid="o-cancel"]'))
    expect(calls.filter((c) => c.options?.method === 'POST')).toHaveLength(0)
    expect(q('[data-testid="portal-confirm"]').textContent).toContain('canceled')
    await click(q('[data-testid="portal-confirm-yes"]'))
    expect(calls.filter((c) => c.options?.method === 'POST')).toHaveLength(1)
    expect(q('[data-testid="o-notice"]').textContent).toBe('Canceled.')
    expect(all('[data-testid="o-cancel"]')).toHaveLength(0)
  })

  it('says so when it had started, and does not offer cancel for a running one', async () => {
    const { q, all } = mount({
      'GET observations/': () => ({ status: 200, data: { count: 2, results: [pending, running] } }),
      'POST observations/7/cancel/': () => ({ status: 409, data: { detail: 'Only pending observations can be canceled.', state: 'in_progress' } }),
    })
    await later()
    expect(all('[data-testid="o-cancel"]')).toHaveLength(1)
    await click(q('[data-testid="o-cancel"]'))
    await click(q('[data-testid="portal-confirm-yes"]'))
    expect(q('[data-testid="o-notice"]').textContent).toContain('no longer pending')
  })

  it('does not send a cancel again after an answer that is not clear', async () => {
    const { q, calls } = mount({
      'GET observations/': () => ({ status: 200, data: { count: 1, results: [pending] } }),
      'POST observations/7/cancel/': () => ({ status: 0, data: null }),
    })
    await later()
    await click(q('[data-testid="o-cancel"]'))
    await click(q('[data-testid="portal-confirm-yes"]'))
    expect(q('[data-testid="o-notice"]').textContent).toContain('No clear answer')
    expect(calls.filter((c) => c.options?.method === 'POST')).toHaveLength(1)
  })

  it('opens the history on the last page, newest first, and goes back a page', async () => {
    const old = row(1, '2026-01-01T01:00:00Z')
    const recent = [row(2, '2026-11-01T01:00:00Z'), row(3, '2026-12-01T01:00:00Z')]
    const { q, all, calls } = mount({
      'GET observations/': (o) => {
        if (o?.params?.state === 'pending,in_progress') return { status: 200, data: { count: 0, results: [] } }
        const page = o?.params?.page ?? '1'
        return page === '2'
          ? { status: 200, data: { count: 3, next: null, previous: 'x', results: recent } }
          : { status: 200, data: { count: 3, next: 'x', previous: null, results: [old, row(9, '2026-02-01T01:00:00Z')] } }
      },
    })
    await later()
    expect(q('[data-testid="o-empty"]').textContent).toContain('Nothing is scheduled')
    await click(q('[data-testid="o-tab-history"]'))
    await later()
    expect(all('[data-testid="o-row"]').map((r) => r.textContent!.match(/M\d/)![0])).toEqual(['M3', 'M2'])
    expect(calls.map((c) => c.options?.params?.page)).toEqual([undefined, undefined, '2'])
    await click(q('[data-testid="o-earlier"]'))
    expect(all('[data-testid="o-row"]').map((r) => r.textContent!.match(/M\d/)![0])).toEqual(['M9', 'M1'])
  })

  it('shows the archive link with a frame check only when there is a link', async () => {
    const { q, all } = mount({
      'GET observations/': (o) =>
        o?.params?.state === 'pending,in_progress'
          ? { status: 200, data: { count: 0, results: [] } }
          : { status: 200, data: { count: 2, results: [row(1, '2026-01-01T01:00:00Z', 'completed', { archive_url: 'https://archive.example/1' }), row(2, '2026-01-02T01:00:00Z')] } },
      'GET observations/1/frames/': () => ({ status: 200, data: { count: 3, reduced: false } }),
    })
    await later()
    await click(q('[data-testid="o-tab-history"]'))
    await later()
    expect(all('a')).toHaveLength(1)
    await click(q('[data-testid="o-check"]'))
    expect(q('[data-testid="o"]').textContent).toContain('3 frames, raw only')
  })

  it('says when the portal has no answer', async () => {
    const { q } = mount({ 'GET observations/': () => ({ status: 200, data: { nope: 1 } }) })
    await later()
    expect(q('[data-testid="o-error"]')).not.toBeNull()
  })
})

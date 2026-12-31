import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PortalAdapter, PortalRequest, PortalResponse } from '../features/portal/adapter'
import { listObservationsBetween } from '../features/portal/api'
import { NIGHT_STATES } from '../features/portal/observations'
import { MAX_REFRESH_MS, REFRESH_MS, createSchedule } from '../features/portal/useSchedule'
import { SITE } from './nightsFixture'

const ok = (data: unknown): PortalResponse => ({ status: 200, data, available: true })
const page = (results: unknown[], next: string | null = null) => ok({ count: results.length, next, results })
const row = (id: number, start: string, minutes: number, state = 'completed', task = 'T1') => ({
  id, task, start, end: new Date(Date.parse(start) + minutes * 60_000).toISOString(), state, target: null, priority: null, archive_url: null,
})
const NOW = '2026-12-24T01:22:00Z'

type Answer = (path: string, params: Record<string, string>) => PortalResponse | Promise<PortalResponse> | undefined
function portal(answer: Answer = () => undefined) {
  const calls: { path: string; params: Record<string, string> }[] = []
  const api: PortalAdapter = {
    signedIn: () => false,
    request: async (path: string, options: PortalRequest = {}) => {
      const params = options.params ?? {}
      calls.push({ path, params })
      const own = answer(path, params)
      if (own) return own
      if (path === 'site/') return ok(SITE)
      if (path === 'me/') return ok({ username: 'tim', is_superuser: true })
      if (path === 'tasks/') return page([{ id: 'T1', name: 'Field', project: 'P' }])
      if (path === 'projects/') return page([{ code: 'P', name: 'Project', users: [] }])
      return page([row(1, '2026-12-24T01:00:00Z', 10)])
    },
  }
  const count = (path: string) => calls.filter((c) => c.path === path).length
  return { api, calls, count, nights: () => calls.filter((c) => c.params.state === NIGHT_STATES.join(',')) }
}
const open: { stop: () => void }[] = []
function start(p: ReturnType<typeof portal>, date: string | null = null) {
  const schedule = createSchedule({ getApi: async () => p.api, date })
  open.push(schedule)
  schedule.start()
  return schedule
}
const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(NOW))
})
afterEach(() => {
  open.splice(0).forEach((s) => s.stop())
  vi.useRealTimers()
})

describe('asking for a night', () => {
  it('asks only for the states that are shown, and for all pages', async () => {
    const p = portal((_path, params) => (params.page ? page([row(2, '2026-12-24T02:00:00Z', 5)]) : page([row(1, '2026-12-24T01:00:00Z', 5)], 'https://x/?page=2')))
    const result = await listObservationsBetween(p.api, NIGHT_STATES, Date.parse('2026-12-23T19:00:00Z'), Date.parse('2026-12-24T19:00:00Z'))
    expect(result.ok && result.value.map((o) => o.id)).toEqual([1, 2])
    expect(p.calls[0]!.params).toEqual({
      state: 'completed,in_progress,pending,failed,aborted', end_after: '2026-12-23T19:00:00.000Z', start_before: '2026-12-24T19:00:00.000Z',
    })
    expect(p.calls[1]!.params.page).toBe('2')
  })
})

describe('the schedule', () => {
  it('loads tonight with names, then only the observations again', async () => {
    const p = portal()
    const s = start(p)
    await settle()
    expect(s.night.value?.date).toBe('2026-12-23')
    expect(s.isTonight.value).toBe(true)
    expect(s.date.value).toBeNull()
    expect(s.observations.value.map((o) => o.id)).toEqual([1])
    expect(s.names.value.get('T1')).toEqual({ id: 'T1', name: 'Field', project: 'P' })
    expect(s.projects.value[0]?.name).toBe('Project')
    expect(s.superuser.value).toBe(true)
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    expect(p.nights().length).toBe(2)
    expect([p.count('tasks/'), p.count('site/'), p.count('me/')]).toEqual([1, 1, 1])
    expect(p.calls.find((c) => c.path === 'tasks/')!.params.all).toBe('true')
  })
  it('looks for a new task once, and not for ever', async () => {
    let task = 'T1'
    const p = portal((path) => (path === 'observations/' ? page([row(1, '2026-12-24T01:00:00Z', 10, 'completed', task)]) : undefined))
    start(p)
    await settle()
    task = 'NEW'
    await vi.advanceTimersByTimeAsync(3 * REFRESH_MS)
    expect(p.nights().length).toBe(4)
    expect(p.count('tasks/')).toBe(2)
  })
  it('asks for the names again after they could not be read', async () => {
    let status = 500
    const p = portal((path) => (path === 'tasks/' && status !== 200 ? { status, data: {}, available: true } : undefined))
    const s = start(p)
    await settle()
    expect(s.error.value).toBeNull()
    expect(s.names.value.size).toBe(0)
    status = 200
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    expect(s.names.value.size).toBe(1)
  })
  it('throws away the late answer for a night that is no longer shown', async () => {
    let release: (r: PortalResponse) => void = () => {}
    const late = new Promise<PortalResponse>((resolve) => (release = resolve))
    const p = portal((path, params) => {
      if (path !== 'observations/') return undefined
      return params.start_before!.startsWith('2026-12-23') ? late : page([row(7, '2026-12-24T01:00:00Z', 10)])
    })
    const s = start(p)
    await settle()
    s.step(-1)
    await settle()
    expect([s.night.value?.date, s.isTonight.value, s.observations.value.length, s.fetchedAt.value]).toEqual(['2026-12-22', false, 0, null])
    s.show(null)
    await settle()
    release(page([row(99, '2026-12-23T01:00:00Z', 10)]))
    await settle()
    expect(s.observations.value.map((o) => o.id)).toEqual([7])
    expect(s.isTonight.value).toBe(true)
  })
  it('calls the present night tonight, however one gets there', async () => {
    const s = start(portal(), '2026-12-22')
    await settle()
    expect([s.isTonight.value, s.date.value]).toEqual([false, '2026-12-22'])
    s.step(1)
    await settle()
    expect([s.isTonight.value, s.date.value]).toEqual([true, null])
  })
  it('moves on at sunrise and names what is left of the last night', async () => {
    // At McDonald the sun rises at about 13:40 UTC.
    vi.setSystemTime(new Date('2026-12-24T14:30:00Z'))
    const p = portal((_path, params) =>
      params.state === 'pending,in_progress'
        ? page([
            row(5, '2026-12-24T14:01:00Z', 201, 'in_progress'),
            row(6, '2026-12-24T14:10:00Z', 5, 'pending'),
            row(7, '2026-08-01T01:00:00Z', 200_000, 'in_progress'),
          ])
        : undefined,
    )
    const s = start(p)
    await settle()
    expect(s.night.value?.date).toBe('2026-12-24')
    expect(s.rest.value.map((o) => o.id)).toEqual([5])
    expect(s.restDate.value).toBe('2026-12-23')
    s.show(s.restDate.value)
    await settle()
    expect([s.night.value?.date, s.rest.value.length]).toEqual(['2026-12-23', 0])
  })
  it('has nothing left over in the middle of the night, and does not ask', async () => {
    const p = portal()
    start(p)
    await settle()
    expect(p.calls.some((c) => c.params.state === 'pending,in_progress')).toBe(false)
  })
  it('pauses in the background and reads at once afterwards', async () => {
    const p = portal()
    const s = start(p)
    await settle()
    s.setPaused(true)
    await vi.advanceTimersByTimeAsync(10 * REFRESH_MS)
    expect(p.nights().length).toBe(1)
    s.setPaused(false)
    await settle()
    expect(p.nights().length).toBe(2)
  })
  it('keeps the last data after an error, asks less often, and recovers', async () => {
    let status = 200
    const p = portal((path) => (path === 'observations/' && status !== 200 ? { status, data: {}, available: true } : undefined))
    const s = start(p)
    await settle()
    status = 500
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    expect(s.error.value?.kind).toBe('server')
    expect(s.observations.value.length).toBe(1)
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    expect(p.nights().length).toBe(2)
    status = 200
    await vi.advanceTimersByTimeAsync(MAX_REFRESH_MS)
    expect(s.error.value).toBeNull()
  })
  it('stops after 401, also when the app comes back, until it is asked to go on', async () => {
    const p = portal(() => ({ status: 401, data: {}, available: true }))
    const s = start(p)
    await settle()
    expect(s.error.value?.kind).toBe('signedOut')
    const asked = p.calls.length
    s.setPaused(true)
    s.setPaused(false)
    await vi.advanceTimersByTimeAsync(MAX_REFRESH_MS)
    expect(p.calls.length).toBe(asked)
    s.reload()
    await settle()
    expect(p.calls.length).toBeGreaterThan(asked)
  })
  it('stops for good', async () => {
    const p = portal()
    const s = start(p)
    await settle()
    s.stop()
    await vi.advanceTimersByTimeAsync(MAX_REFRESH_MS)
    expect(p.nights().length).toBe(1)
  })
})

describe('reservations in the schedule', () => {
  const r = (id: number, start: string, end: string) => ({ id, start, end, blocked_start: start, blocked_end: end, reason: 'x', cameras_unplugged: false })
  const night = [r(1, '2026-12-23T20:00:00Z', '2026-12-23T21:00:00Z'), r(2, '2027-01-23T20:00:00Z', '2027-01-23T21:00:00Z')]
  const begin = (p: ReturnType<typeof portal>, has: boolean) => {
    const s = createSchedule({ getApi: async () => p.api, date: null, hasReservations: () => has })
    open.push(s)
    s.start()
    return s
  }
  it('are asked for only where there are any', async () => {
    const p = portal()
    const s = begin(p, false)
    await settle()
    expect(p.count('reservations/')).toBe(0)
    expect(s.reservationsFailed.value).toBe(false)
  })
  it('are those of the shown night, also the ones that are over', async () => {
    const p = portal((path) => (path === 'reservations/' ? page(night) : undefined))
    const s = begin(p, true)
    await settle()
    expect(p.calls.find((c) => c.path === 'reservations/')!.params.all).toBe('true')
    expect(s.reservations.value.map((x) => x.id)).toEqual([1])
  })
  it('do not take the schedule with them when they fail, and the last ones stay', async () => {
    let broken = false
    const p = portal((path) => (path === 'reservations/' ? (broken ? { status: 500, data: {}, available: true } : page(night)) : undefined))
    const s = begin(p, true)
    await settle()
    broken = true
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    expect(s.error.value).toBeNull()
    expect(s.observations.value).toHaveLength(1)
    expect(s.reservationsFailed.value).toBe(true)
    expect(s.reservations.value.map((x) => x.id)).toEqual([1])
  })
})

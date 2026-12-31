import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PortalAdapter, PortalRequest, PortalResponse } from '../features/portal/adapter'
import { createReservation, deleteReservation, listReservations, patchReservation } from '../features/portal/api'
import {
  blankDraft, differs, draftBody, draftErrors, draftOf, fromLocalInput, otherRangeText, parseReservation, parseReservationPage, phaseOf, proposedEnd,
  rangeText, toLocalInput, type Reservation,
} from '../features/portal/reservations'
import { createReservations, RESERVATIONS_REFRESH_MS } from '../features/portal/useReservations'

const zone = process.env.TZ
const inZone = (tz: string) => void (process.env.TZ = tz)
beforeEach(() => inZone('Europe/Berlin'))
afterAll(() => {
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})

const RAW = {
  id: 3, start: '2027-01-14T18:00:00Z', end: '2027-01-14T21:00:00Z', blocked_start: '2027-01-14T17:15:00Z', blocked_end: '2027-01-14T21:00:00Z',
  reason: 'Public night', created_by: 'tim', cameras_unplugged: true,
}
const R = parseReservation(RAW)!
const at = (iso: string) => Date.parse(iso)

describe('reading', () => {
  it('a reservation, and none that is not understood', () => {
    expect(R).toEqual({
      id: 3, start: at(RAW.start), end: at(RAW.end), blockedStart: at(RAW.blocked_start), blockedEnd: at(RAW.end), reason: 'Public night', createdBy: 'tim', camerasUnplugged: true,
    })
    for (const created_by of [null, undefined]) expect(parseReservation({ ...RAW, created_by })?.createdBy).toBeNull()
    for (const wrong of [{ start: 'soon' }, { blocked_start: null }, { id: '3' }, { cameras_unplugged: undefined }]) expect(parseReservation({ ...RAW, ...wrong })).toBeNull()
  })
  it('a list as a whole: a missing one would look like free time', () => {
    expect(parseReservationPage({ results: [RAW], next: null })).toEqual({ items: [R], more: false })
    expect(parseReservationPage({ results: [RAW, {}], next: null })).toBeNull()
    expect(parseReservationPage([])).toBeNull()
  })
  it('knows what is on now', () => {
    expect(['2027-01-14T17:00:00Z', '2027-01-14T17:15:00Z', '2027-01-14T18:00:00Z', '2027-01-14T21:00:00Z'].map((t) => phaseOf(R, at(t)))).toEqual(['future', 'warmUp', 'now', 'past'])
  })
})

describe('times', () => {
  it('as text, in the zone of the phone and in others', () => {
    expect(rangeText(R.start, R.end)).toBe('Thu 14 Jan 2027, 19:00 to 22:00')
    expect(otherRangeText(R.start, R.end, 'UTC')).toBe('18:00 to 21:00')
    // over midnight here, not in UTC
    const late = [at('2027-01-14T21:00:00Z'), at('2027-01-14T23:30:00Z')] as const
    expect(rangeText(...late)).toBe('Thu 14 Jan 2027, 22:00 to Fri 15 Jan 2027, 00:30')
    expect(otherRangeText(...late, 'UTC')).toBe('Thu 14 Jan 2027, 21:00 to 23:30')
  })
  it('of a phone in another zone than the telescope are noticed', () => {
    expect(differs(R.start, 'Europe/Berlin')).toBe(false)
    expect(differs(R.start, 'Europe/Paris')).toBe(false)
    expect(differs(R.start, undefined)).toBe(false)
    inZone('America/Chicago')
    expect(differs(R.start, 'Europe/Berlin')).toBe(true)
    expect(toLocalInput(R.start)).toBe('2027-01-14T12:00')
    expect(fromLocalInput('2027-01-14T12:00')).toBe(R.start)
  })
  it('from a field and back, in winter and in summer', () => {
    for (const [text, utc] of [['2027-01-14T19:00', '2027-01-14T18:00:00Z'], ['2027-07-14T22:00', '2027-07-14T20:00:00Z']] as const) {
      expect(fromLocalInput(text)).toBe(at(utc))
      expect(toLocalInput(at(utc))).toBe(text)
    }
    for (const text of ['', '2027-01', 'x']) expect(fromLocalInput(text)).toBeNull()
  })
  it('when the clocks change: an hour that does not exist, and one that exists twice', () => {
    expect(fromLocalInput('2027-03-28T02:30')).toBe(at('2027-03-28T01:30:00Z'))
    // 02:30 is 00:30 and 01:30 UTC; an untouched field keeps the one it had
    const second = at('2027-10-31T01:30:00Z')
    expect(toLocalInput(second)).toBe('2027-10-31T02:30')
    expect(fromLocalInput('2027-10-31T02:30')).toBe(at('2027-10-31T00:30:00Z'))
    expect(fromLocalInput('2027-10-31T02:30', second)).toBe(second)
  })
})

describe('the form', () => {
  const draft = { ...blankDraft(), start: '2027-01-14T19:00', end: '2027-01-14T22:00', reason: ' Public night ' }
  it('names what is missing or wrong', () => {
    expect(Object.keys(draftErrors(blankDraft()))).toEqual(['start', 'end', 'reason'])
    expect(draftErrors({ ...draft, end: draft.start })).toEqual({ end: 'Must be after the start.' })
    expect(draftErrors({ ...draft, reason: '  ' })).toEqual({ reason: 'Must not be empty.' })
    expect(draftErrors(draft)).toEqual({})
  })
  it('proposes an end', () => {
    expect(proposedEnd('2027-01-14T22:00')).toBe('2027-01-15T01:00')
    expect(proposedEnd('')).toBe('')
  })
  it('sends everything for a new one, and only the changes otherwise', () => {
    expect(draftBody(draft)).toEqual({ start: '2027-01-14T18:00:00.000Z', end: '2027-01-14T21:00:00.000Z', reason: 'Public night', cameras_unplugged: true })
    expect(draftBody(draftOf(R), R)).toEqual({})
    expect(draftBody({ ...draftOf(R), end: '2027-01-14T23:00', camerasUnplugged: false }, R)).toEqual({ end: '2027-01-14T22:00:00.000Z', cameras_unplugged: false })
    // seconds that the field doesn't show are no change
    const odd: Reservation = { ...R, start: R.start + 17_000 }
    expect(draftBody(draftOf(odd), odd)).toEqual({})
  })
})

const ok = (data: unknown): PortalResponse => ({ status: 200, data, available: true })
function portal(answer: (path: string, options: PortalRequest) => PortalResponse | undefined = () => undefined) {
  const calls: { path: string; method: string; params?: Record<string, string>; body?: unknown }[] = []
  const api: PortalAdapter = {
    signedIn: () => true,
    request: async (path, options = {}) => {
      calls.push({ path, method: options.method ?? 'GET', params: options.params, body: options.body })
      return answer(path, options) ?? (path === 'me/' ? ok({ username: 'tim', can_manage_reservations: true }) : ok({ results: [RAW], next: null }))
    },
  }
  return { api, calls, lists: () => calls.filter((c) => c.path === 'reservations/' && c.method === 'GET').length }
}

describe('requests', () => {
  it('list all pages', async () => {
    const p = portal((_path, o) => (o.params?.page ? undefined : ok({ results: [{ ...RAW, id: 1 }], next: 'https://x/?page=2' })))
    const result = await listReservations(p.api)
    expect(result.ok && result.value.map((r) => r.id)).toEqual([1, 3])
    expect(p.calls.map((c) => c.params)).toEqual([{ all: 'true' }, { all: 'true', page: '2' }])
  })
  it('create and change', async () => {
    const p = portal(() => ok(RAW))
    expect(await createReservation(p.api, { reason: 'x' })).toEqual({ ok: true, value: R })
    expect(await patchReservation(p.api, 3, { reason: 'x' })).toEqual({ ok: true, value: R })
    expect(p.calls.map((c) => [c.method, c.path])).toEqual([['POST', 'reservations/'], ['PATCH', 'reservations/3/']])
  })
  it('delete: no body is a success, no answer is not', async () => {
    const answers: [PortalResponse, string][] = [
      [{ status: 204, data: null, available: false }, 'ok'],
      [{ status: 403, data: { detail: 'no' }, available: true }, 'noAccess'],
      [{ status: 404, data: {}, available: true }, 'notFound'],
      [{ status: 0, data: null, available: false, timedOut: true }, 'unknown'],
      [{ status: 0, data: null, available: false }, 'unknown'],
      [{ status: 502, data: null, available: false }, 'unavailable'],
    ]
    for (const [answer, kind] of answers) {
      const result = await deleteReservation(portal(() => answer).api, 3)
      expect(result.ok ? 'ok' : result.error.kind).toBe(kind)
    }
  })
})

describe('the list of the page', () => {
  beforeEach(() => void vi.useFakeTimers())
  const open: { stop: () => void }[] = []
  afterEach(() => {
    open.splice(0).forEach((s) => s.stop())
    vi.useRealTimers()
  })
  const start = async (p: { api: PortalAdapter } | null) => {
    const s = createReservations({ getApi: async () => p?.api ?? null })
    open.push(s)
    s.start()
    await vi.advanceTimersByTimeAsync(0)
    return s
  }
  it('is read again every minute, but not while a form is open', async () => {
    const p = portal()
    const s = await start(p)
    expect(s.all.value).toEqual([R])
    expect(s.canManage.value).toBe(true)
    await vi.advanceTimersByTimeAsync(RESERVATIONS_REFRESH_MS)
    expect(p.lists()).toBe(2)
    s.setPaused(true)
    await vi.advanceTimersByTimeAsync(10 * RESERVATIONS_REFRESH_MS)
    expect(p.lists()).toBe(2)
    s.setPaused(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(p.lists()).toBe(3)
  })
  it('offers no changes to someone without the right, or when an old portal does not say', async () => {
    const s = await start(portal((path) => (path === 'me/' ? ok({ username: 'x' }) : undefined)))
    expect(s.canManage.value).toBe(false)
  })
  it('stays when a refresh fails, and stops asking without access', async () => {
    let status = 200
    const p = portal(() => (status === 200 ? undefined : { status, data: {}, available: true }))
    const s = await start(p)
    status = 403
    await vi.advanceTimersByTimeAsync(RESERVATIONS_REFRESH_MS)
    expect(s.error.value?.kind).toBe('noAccess')
    expect(s.all.value).toEqual([R])
    await vi.advanceTimersByTimeAsync(5 * RESERVATIONS_REFRESH_MS)
    expect(p.lists()).toBe(2)
  })
  it('is read again after a write, also if nobody knows whether it was done, and the write is sent once', async () => {
    for (const [answer, lists] of [
      [ok(RAW), 2],
      [{ status: 0, data: null, available: false, timedOut: true as const }, 2],
      [{ status: 400, data: { end: ['no'] }, available: true }, 1],
    ] as [PortalResponse, number][]) {
      const p = portal((_path, o) => (o.method === 'POST' ? answer : undefined))
      const s = await start(p)
      await s.create({ reason: 'x' })
      expect(p.lists()).toBe(lists)
      expect(p.calls.filter((c) => c.method === 'POST')).toHaveLength(1)
    }
  })
  it('says when the site has none', async () => {
    expect((await start(null)).error.value?.kind).toBe('noPortal')
  })
})

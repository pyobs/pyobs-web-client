import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref } from 'vue'

const keycloakFetch = vi.fn()
const status = ref('signedIn')
vi.mock('@/utils/keycloakFetch', () => ({ keycloakFetch }))
vi.mock('@/composables/useKeycloak', () => ({ useKeycloak: () => ({ status }) }))

const api = await import('../features/hub/portalApi')

const API = 'https://observe.iag50srv.astro.physik.uni-goettingen.de/api/'
const obs = (extra: Record<string, unknown> = {}) => ({
  id: 7,
  task: 'M31',
  start: '2026-12-09T20:00:00Z',
  end: '2026-12-09T20:30:00Z',
  state: 'pending',
  target: null,
  obsnum: null,
  priority: 1,
  archive_url: null,
  ...extra,
})
const ok = (data: unknown, code = 200) => ({ status: code, data, available: typeof data === 'object' && data !== null })

describe('parseObservations', () => {
  it('reads the results of a page', () => {
    expect(api.parseObservations({ count: 1, results: [obs()] })).toEqual([
      { id: '7', task: 'M31', start: Date.parse('2026-12-09T20:00:00Z'), end: Date.parse('2026-12-09T20:30:00Z'), state: 'pending' },
    ])
  })

  it('leaves out entries that do not fit and keeps the rest', () => {
    const list = api.parseObservations({
      results: [obs({ state: 'exploded' }), obs({ task: '' }), obs({ start: 'soon' }), obs({ id: null }), 'x', obs({ id: 8 })],
    })
    expect(list?.map((o) => o.id)).toEqual(['8'])
  })

  it('takes an empty page, and rejects anything that is not a page', () => {
    expect(api.parseObservations({ results: [] })).toEqual([])
    for (const raw of [null, [], 'x', {}, { results: 'x' }]) expect(api.parseObservations(raw)).toBeNull()
  })
})

describe('parseTaskName and parseIsSuperuser', () => {
  it('read their one field', () => {
    expect(api.parseTaskName({ id: 'M31', name: 'Andromeda' })).toBe('Andromeda')
    expect(api.parseTaskName({ name: '' })).toBeNull()
    expect(api.parseTaskName(null)).toBeNull()
    expect(api.parseIsSuperuser({ is_superuser: false })).toBe(false)
    expect(api.parseIsSuperuser({ is_superuser: 'yes' })).toBeNull()
  })
})

describe('fetchCurrentAndNext', () => {
  beforeEach(() => {
    keycloakFetch.mockReset()
    status.value = 'signedIn'
  })
  const NOW = Date.parse('2026-12-09T20:00:00Z')
  const urlOf = (n: number) => String(keycloakFetch.mock.calls[n]?.[0])

  it('asks for the running and the next 24 hours, with a timeout and without signing out', async () => {
    keycloakFetch.mockResolvedValue(ok({ results: [] }))
    await api.fetchCurrentAndNext(API, NOW)
    expect(urlOf(0)).toBe(`${API}observations/?state=in_progress`)
    expect(urlOf(1)).toContain('state=pending')
    expect(urlOf(1)).toContain(`start_after=${encodeURIComponent('2026-12-09T20:00:00.000Z')}`)
    expect(urlOf(1)).toContain(`start_before=${encodeURIComponent('2026-12-10T20:00:00.000Z')}`)
    expect(keycloakFetch.mock.calls[0]?.[1]).toEqual({ timeoutMs: api.PORTAL_TIMEOUT_MS, expireOnRejected: false })
  })

  it('takes the first pending row, and of equally recent running rows the first', async () => {
    keycloakFetch
      .mockResolvedValueOnce(ok({ results: [obs({ id: 1, state: 'in_progress' }), obs({ id: 2, state: 'in_progress' })] }))
      .mockResolvedValueOnce(ok({ results: [obs({ id: 3 })] }))
    const result = await api.fetchCurrentAndNext(API, NOW)
    expect(result.ok && [result.value.current?.id, result.value.next?.id]).toEqual(['1', '3'])
  })

  describe('the running observation', () => {
    const at = (offsetMs: number) => new Date(NOW + offsetMs).toISOString()
    const running = (id: number, start: number, end: number) =>
      obs({ id, state: 'in_progress', start: at(start), end: at(end) })
    const currentOf = async (rows: unknown[]) => {
      keycloakFetch.mockResolvedValueOnce(ok({ results: rows })).mockResolvedValueOnce(ok({ results: [] }))
      const result = await api.fetchCurrentAndNext(API, NOW)
      return result.ok ? (result.value.current?.id ?? null) : 'error'
    }
    const MIN = 60_000
    const DAY = 24 * 60 * MIN

    it('ignores one that ended months ago', async () => {
      expect(await currentOf([running(1, -150 * DAY, -150 * DAY + 10 * MIN)])).toBeNull()
    })

    it('prefers the real one over an older stuck one, whatever the order', async () => {
      const stuck = running(1, -150 * DAY, -150 * DAY + 10 * MIN)
      const real = running(2, -10 * MIN, 20 * MIN)
      expect(await currentOf([stuck, real])).toBe('2')
      expect(await currentOf([real, stuck])).toBe('2')
    })

    it('keeps one that ran past its end by less than 30 min, and drops it after that', async () => {
      expect(await currentOf([running(1, -60 * MIN, -29 * MIN)])).toBe('1')
      expect(await currentOf([running(1, -60 * MIN, -31 * MIN)])).toBeNull()
    })

    it('ignores one that has not started yet', async () => {
      expect(await currentOf([running(1, 5 * MIN, 30 * MIN)])).toBeNull()
    })

    it('takes the one that started last when several are running', async () => {
      expect(await currentOf([running(1, -40 * MIN, 20 * MIN), running(2, -10 * MIN, 20 * MIN)])).toBe('2')
    })
  })

  it('isRunning: started, and not past the end by 30 min or more', () => {
    const o = { start: NOW - 3_600_000, end: NOW }
    expect(api.isRunning(o, NOW)).toBe(true)
    expect(api.isRunning(o, NOW + 29 * 60_000)).toBe(true)
    expect(api.isRunning(o, NOW + 30 * 60_000)).toBe(false)
    expect(api.isRunning({ start: NOW + 1, end: NOW + 1000 }, NOW)).toBe(false)
  })

  it('says nothing is running or planned for empty pages', async () => {
    keycloakFetch.mockResolvedValue(ok({ results: [] }))
    expect(await api.fetchCurrentAndNext(API, NOW)).toEqual({ ok: true, value: { current: null, next: null } })
  })

  it('counts a 401 while signed in as no access, and without a login as signed out', async () => {
    keycloakFetch.mockResolvedValue(ok(null, 401))
    expect(await api.fetchCurrentAndNext(API, NOW)).toEqual({ ok: false, error: 'noAccess' })
    status.value = 'signedOut'
    expect(await api.fetchCurrentAndNext(API, NOW)).toEqual({ ok: false, error: 'signedOut' })
  })

  it.each([
    ['a 403', ok({}, 403), 'noAccess'],
    ['a timeout', { status: 0, data: null, available: false, timedOut: true }, 'timeout'],
    ['no answer', { status: 0, data: null, available: false }, 'unavailable'],
    ['a server error', ok({ detail: 'x' }, 500), 'server'],
    ['a page that does not fit', ok({ nope: 1 }), 'unavailable'],
  ])('reports %s', async (_name, response, error) => {
    keycloakFetch.mockResolvedValue(response)
    expect(await api.fetchCurrentAndNext(API, NOW)).toEqual({ ok: false, error })
  })

  it('does not send a token to a destination keycloakFetch refuses', async () => {
    keycloakFetch.mockRejectedValue(new Error('Not sending a login token'))
    expect(await api.fetchCurrentAndNext(API, NOW)).toEqual({ ok: false, error: 'unavailable' })
  })

  it('asks for a task name and for the user', async () => {
    keycloakFetch.mockResolvedValueOnce(ok({ name: 'Andromeda' })).mockResolvedValueOnce(ok({ is_superuser: true }))
    expect(await api.fetchTaskName(API, 'M 31')).toEqual({ ok: true, value: 'Andromeda' })
    expect(urlOf(0)).toBe(`${API}tasks/M%2031/`)
    expect(await api.fetchIsSuperuser(API)).toEqual({ ok: true, value: true })
    expect(urlOf(1)).toBe(`${API}me/`)
  })
})

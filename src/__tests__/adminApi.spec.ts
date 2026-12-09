import { describe, it, expect, vi } from 'vitest'

vi.mock('@/utils/keycloakFetch', () => ({ keycloakFetch: vi.fn() }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
  CapacitorHttp: { get: vi.fn() },
}))

const api = await import('../features/admin/api')
const { formatAge, formatUptime, logLevel, olderThan, statusColor } = await import('../features/admin/format')
const { nextDelay, POLL_MS, MAX_POLL_MS } = await import('../features/admin/useAdmin')

describe('contract validation', () => {
  it('accepts the public app info', () => {
    expect(api.parseAppInfo({ api_version: 1, bearer: true, features: ['status', 7] })).toEqual({
      apiVersion: 1,
      bearer: true,
      features: ['status'],
    })
  })

  it('rejects app info with missing fields', () => {
    expect(api.parseAppInfo({ bearer: true })).toBeNull()
    expect(api.parseAppInfo({ api_version: 1 })).toBeNull()
    expect(api.parseAppInfo('x')).toBeNull()
    expect(api.parseAppInfo(null)).toBeNull()
  })

  it('reads statuses and rejects a row without a name or status', () => {
    const ok = api.parseStatuses({
      modules: [{ name: 'camera', status: 'running', stats: { uptime_seconds: 5, memory_mb: 1.5 }, restarting: false }],
    })
    expect(ok?.[0]).toMatchObject({ name: 'camera', status: 'running', restarting: false })
    expect(ok?.[0]?.stats?.uptimeSeconds).toBe(5)
    expect(api.parseStatuses({ modules: [{ name: 'camera' }] })).toBeNull()
    expect(api.parseStatuses({ modules: [{ status: 'running' }] })).toBeNull()
    expect(api.parseStatuses({})).toBeNull()
  })

  it('reads the user and rejects hosts without a name', () => {
    expect(api.parseMe({ username: 'tim', hosts: [{ name: 'iag50srv' }] })?.hosts[0]?.label).toBe('iag50srv')
    expect(api.parseMe({ username: 'tim', hosts: [{ label: 'x' }] })).toBeNull()
    expect(api.parseMe({ hosts: [] })).toBeNull()
  })

  it('checks actions and logs', () => {
    expect(api.parseActionResult({ success: true, output: 'ok' })).toEqual({ success: true, output: 'ok' })
    expect(api.parseActionResult({ output: 'ok' })).toBeNull()
    expect(api.parseLogs({ lines: ['a'] })).toEqual({ lines: ['a'] })
    expect(api.parseLogs({ lines: [1] })).toBeNull()
  })

  it('builds endpoints with host and parameters', () => {
    expect(api.endpoint('https://a.example/api', 'statuses/', 'h1')).toBe('https://a.example/api/statuses/?host=h1')
    expect(api.endpoint('https://a.example/api/', api.paths.logs('x y'), 'h', { lines: '300' })).toBe(
      'https://a.example/api/modules/x%20y/logs/?host=h&lines=300',
    )
  })
})

describe('call', () => {
  it('maps responses to errors', async () => {
    const { keycloakFetch } = await import('../utils/keycloakFetch')
    const fetchMock = vi.mocked(keycloakFetch)
    const parse = (raw: unknown) => raw
    fetchMock.mockResolvedValueOnce({ status: 401, data: null, available: true })
    expect(await api.call('u', parse)).toEqual({ ok: false, error: { kind: 'signedOut' } })
    fetchMock.mockResolvedValueOnce({ status: 403, data: { error: 'no' }, available: true })
    expect(await api.call('u', parse)).toEqual({ ok: false, error: { kind: 'forbidden', message: 'no' } })
    fetchMock.mockResolvedValueOnce({ status: 0, data: null, available: false })
    expect(await api.call('u', parse)).toEqual({ ok: false, error: { kind: 'unavailable' } })
    fetchMock.mockRejectedValueOnce(new Error('refused'))
    expect(await api.call('u', parse)).toEqual({ ok: false, error: { kind: 'unavailable' } })
    fetchMock.mockResolvedValueOnce({ status: 200, data: { a: 1 }, available: true })
    expect(await api.call('u', () => null)).toEqual({ ok: false, error: { kind: 'unavailable' } })
    fetchMock.mockResolvedValueOnce({ status: 200, data: { a: 1 }, available: true })
    expect(await api.call('u', parse)).toEqual({ ok: true, value: { a: 1 } })
  })
})

describe('polling delay', () => {
  it('backs off on errors and is capped', () => {
    expect(nextDelay(0)).toBe(POLL_MS)
    expect(nextDelay(1)).toBe(2 * POLL_MS)
    expect(nextDelay(10)).toBe(MAX_POLL_MS)
  })
})

describe('format helpers', () => {
  it('formats ages and uptimes', () => {
    expect(formatAge(5)).toBe('5 s ago')
    expect(formatAge(125)).toBe('2 min ago')
    expect(formatAge(7300)).toBe('2 h ago')
    expect(formatUptime(3700)).toBe('1 h 1 min')
    expect(formatUptime(90000)).toBe('1 d 1 h')
  })

  it('finds log levels and the older-than time', () => {
    expect(logLevel('2026-12-08 10:00:00 [ERROR] x')).toBe('error')
    expect(logLevel('no timestamp')).toBe('none')
    expect(olderThan(['2026-12-08 10:00:00 [INFO] x'])).toBe('2026-12-08T10:00:00Z')
    expect(olderThan([])).toBeUndefined()
    expect(statusColor('failed')).toBe('danger')
  })
})

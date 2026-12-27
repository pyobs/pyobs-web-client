import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

let lifecycle: (state: { isActive: boolean }) => void = () => {}
const call = vi.fn()

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn(async (_event: string, cb: typeof lifecycle) => {
      lifecycle = cb
      return { remove: async () => {} }
    }),
  },
}))
vi.mock('@/composables/useKeycloak', () => ({ useKeycloak: () => ({ status: { value: 'signedIn' } }) }))
vi.mock('@/features/admin/useAdminSite', () => ({
  adminApi: () => 'https://admin.example/api/',
  checkAdmin: async () => {},
}))
vi.mock('@/features/admin/api', async (original) => ({
  ...(await original<typeof import('../features/admin/api')>()),
  call,
}))

const { createAdmin, POLL_MS, STATUSES_TIMEOUT_MS } = await import('../features/admin/useAdmin')

function answer(url: string) {
  if (url.includes('app/me')) return { ok: true, value: { username: 'tim', hosts: [{ name: 'h', label: 'h' }] } }
  return { ok: true, value: [{ name: 'camera', status: 'running', stats: null, restarting: false, remarks: '', restartError: '' }] }
}

describe('admin polling', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    call.mockReset()
    call.mockImplementation(async (url: string) => answer(url))
  })
  afterEach(() => vi.useRealTimers())

  const statusCalls = () => call.mock.calls.filter(([url]) => String(url).includes('statuses')).length

  it('polls every 10 s, pauses in the background, reads again on return', async () => {
    const admin = createAdmin('example.org')
    admin.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(statusCalls()).toBe(1)
    expect(admin.counts.value.running).toBe(1)

    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(statusCalls()).toBe(2)

    lifecycle({ isActive: false })
    await vi.advanceTimersByTimeAsync(POLL_MS * 5)
    expect(statusCalls()).toBe(2)

    lifecycle({ isActive: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(statusCalls()).toBe(3)
    admin.release()
    await vi.advanceTimersByTimeAsync(POLL_MS * 3)
    expect(statusCalls()).toBe(3)
  })

  it('stops asking after a 401 and keeps the error', async () => {
    call.mockImplementation(async () => ({ ok: false, error: { kind: 'signedOut' } }))
    const admin = createAdmin('example.org')
    admin.acquire()
    await vi.advanceTimersByTimeAsync(POLL_MS * 4)
    expect(call).toHaveBeenCalledTimes(1)
    expect(admin.error.value?.kind).toBe('signedOut')
    admin.release()
  })

  it('a host that hangs holds up neither the others nor the next reading', async () => {
    const hosts = [{ name: 'a', label: 'a' }, { name: 'b', label: 'b' }]
    call.mockImplementation(async (url: string, _parse: unknown, request: { timeoutMs?: number }) => {
      if (url.includes('app/me')) return { ok: true, value: { username: 'tim', hosts } }
      if (!url.includes('host=b')) return answer(url)
      expect(request.timeoutMs).toBeGreaterThan(0)
      await new Promise((resolve) => setTimeout(resolve, request.timeoutMs))
      return { ok: false, error: { kind: 'timeout' } }
    })
    const admin = createAdmin('example.org')
    admin.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(admin.modules.value.a).toHaveLength(1)
    expect(admin.loading.value).toBe(false)

    await vi.advanceTimersByTimeAsync(STATUSES_TIMEOUT_MS)
    expect(admin.hostErrors.value).toEqual({ b: { kind: 'timeout' } })
    expect(admin.error.value).toBeNull()
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(statusCalls()).toBe(4)
    admin.release()
  })

  it('goes down and comes back: the last data stays, with its age', async () => {
    const admin = createAdmin('example.org')
    admin.acquire()
    await vi.advanceTimersByTimeAsync(0)
    const read = admin.hostUpdated.value.h!.getTime()

    call.mockImplementation(async () => ({ ok: false, error: { kind: 'unavailable' } }))
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(admin.error.value?.kind).toBe('unavailable')
    expect(admin.modules.value.h).toHaveLength(1)
    expect(admin.hostUpdated.value.h!.getTime()).toBe(read)

    call.mockImplementation(async (url: string) => answer(url))
    await vi.advanceTimersByTimeAsync(POLL_MS * 2)
    expect(admin.error.value).toBeNull()
    expect(admin.hostErrors.value).toEqual({})
    expect(admin.hostUpdated.value.h!.getTime()).toBeGreaterThan(read)
    admin.release()
  })
})

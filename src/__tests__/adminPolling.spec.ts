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

const { createAdmin, POLL_MS } = await import('../features/admin/useAdmin')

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
})

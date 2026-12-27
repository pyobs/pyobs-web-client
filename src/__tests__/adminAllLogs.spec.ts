import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

let lifecycle: (state: { isActive: boolean }) => void = () => {}
const call = vi.fn()
const status = ref('signedIn')

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn(async (_event: string, cb: typeof lifecycle) => {
      lifecycle = cb
      return { remove: async () => {} }
    }),
  },
}))
vi.mock('@/composables/useKeycloak', () => ({ useKeycloak: () => ({ status }) }))
vi.mock('@/features/admin/useAdminSite', () => ({ adminApi: () => 'https://admin.example/api/', checkAdmin: async () => {} }))
vi.mock('@/features/admin/api', async (original) => ({
  ...(await original<typeof import('../features/admin/api')>()),
  call,
}))

const { createAllLogs, MAX_LINES, PAGE, REFRESH_MS } = await import('../features/admin/useAllLogs')
const { useLogSelection, removeLogSelection } = await import('../features/admin/logSelection')

const at = (second: number, text = 'x') =>
  `${new Date(Date.UTC(2026, 11, 24, 10, 0, second)).toISOString().slice(0, 19).replace('T', ' ')} [INFO] (camera) a.py:1 ${text}`
const page = (lines: string[], unreachable: { name: string; error: string }[] = []) => ({ ok: true, value: { lines, unreachable } })
const query = (index: number) => new URL(String(call.mock.calls[index]![0])).searchParams

function create(following = () => true, hold = () => false) {
  const modules = ref(['h1:camera', 'h2:dome'])
  const filter = ref('')
  const live = ref(true)
  const logs = createAllLogs({ domain: 'example.org', modules, filter, live, following, hold })
  return { logs, modules, filter, live }
}
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

describe('all logs', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    status.value = 'signedIn'
    call.mockReset()
    call.mockResolvedValue(page([at(20, 'a')]))
  })
  afterEach(() => vi.useRealTimers())

  it('sends all modules, then asks only for the last seconds', async () => {
    const { logs } = create()
    logs.start()
    await wait()
    expect(query(0).get('modules')).toBe('h1:camera,h2:dome')
    expect(query(0).has('since')).toBe(false)
    expect(logs.loading.value).toBe(false)

    call.mockResolvedValue(page([at(20, 'a'), at(21, 'b')]))
    await wait(REFRESH_MS)
    expect(query(1).get('since')).toBe('2026-12-24T10:00:10Z')
    expect(logs.lines.value).toEqual([at(20, 'a'), at(21, 'b')])
    logs.stop()
  })

  it('pauses in the background, while held and when switched off', async () => {
    let held = false
    const { logs, live } = create(undefined, () => held)
    logs.start()
    await wait()
    lifecycle({ isActive: false })
    await wait(REFRESH_MS * 5)
    expect(call).toHaveBeenCalledTimes(1)
    lifecycle({ isActive: true })
    await wait()
    expect(call).toHaveBeenCalledTimes(2)

    held = true
    await wait(REFRESH_MS * 3)
    expect(call).toHaveBeenCalledTimes(2)
    held = false
    await wait(REFRESH_MS)
    expect(call).toHaveBeenCalledTimes(3)

    live.value = false
    await wait(REFRESH_MS * 5)
    expect(call).toHaveBeenCalledTimes(3)
    logs.stop()
  })

  it('takes a full answer as the newest page', async () => {
    const { logs } = create()
    logs.start()
    await wait()
    const full = Array.from({ length: PAGE }, (_, i) => at(100 + i))
    call.mockResolvedValue(page(full))
    await wait(REFRESH_MS)
    expect(logs.lines.value).toEqual(full)
    logs.stop()
  })

  it('reads everything again when a host was away', async () => {
    call.mockResolvedValue(page([at(20)], [{ name: 'h2', error: 'down' }]))
    const { logs } = create()
    logs.start()
    await wait()
    expect(logs.unreachable.value).toEqual([{ name: 'h2', error: 'down' }])
    call.mockResolvedValue(page([at(5, 'h2 was away'), at(20)]))
    await wait(REFRESH_MS)
    expect(query(1).has('since')).toBe(false)
    expect(logs.lines.value).toHaveLength(2)
    expect(logs.unreachable.value).toEqual([])
    logs.stop()
  })

  it('throws away the answer to an earlier filter', async () => {
    let answer: (value: unknown) => void = () => {}
    call.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const { logs, filter } = create()
    logs.start()
    await wait()
    filter.value = 'needle'
    await nextTick()
    call.mockResolvedValue(page([at(1, 'needle')]))
    answer(page([at(1, 'other')]))
    await wait()
    expect(query(1).get('filter')).toBe('needle')
    expect(logs.lines.value).toEqual([at(1, 'needle')])
    expect(logs.loading.value).toBe(false)
    logs.stop()
  })

  it('asks nothing without modules', async () => {
    const { logs, modules } = create()
    modules.value = []
    logs.start()
    await wait(REFRESH_MS * 2)
    expect(call).not.toHaveBeenCalled()
    modules.value = ['h1:camera']
    await wait()
    expect(query(0).get('modules')).toBe('h1:camera')
    logs.stop()
  })

  it('puts older lines in front until there are none', async () => {
    const { logs, live } = create()
    live.value = false
    logs.start()
    await wait()
    const apply = async (change: () => void) => change()
    call.mockResolvedValue(page([at(10, 'old'), at(20, 'a')]))
    void logs.loadOlder(apply)
    await wait()
    expect(query(1).get('before')).toBe('2026-12-24T10:00:20Z')
    expect(logs.lines.value).toEqual([at(10, 'old'), at(20, 'a')])
    expect(logs.end.value).toBe(false)

    call.mockResolvedValue(page([at(10, 'old')]))
    void logs.loadOlder(apply)
    await wait()
    expect(logs.end.value).toBe(true)
    expect(logs.loadingOlder.value).toBe(false)
    logs.stop()
  })

  it('drops the oldest lines only while following', async () => {
    let following = false
    const { logs } = create(() => following)
    logs.start()
    await wait()
    logs.lines.value = Array.from({ length: MAX_LINES + 50 }, (_, i) => at(i))
    call.mockResolvedValue(page(Array.from({ length: 12 }, (_, i) => at(MAX_LINES + 39 + i))))
    await wait(REFRESH_MS)
    expect(logs.lines.value).toHaveLength(MAX_LINES + 51)
    following = true
    await wait(REFRESH_MS)
    expect(logs.lines.value).toHaveLength(MAX_LINES)
    expect(logs.lines.value.at(-1)).toBe(at(MAX_LINES + 50))
    logs.stop()
  })

  it('keeps the lines and slows down after errors, stops after a 401 until the next login', async () => {
    const { logs } = create()
    logs.start()
    await wait()
    call.mockResolvedValue({ ok: false, error: { kind: 'timeout' } })
    await wait(REFRESH_MS)
    expect(logs.lines.value).toHaveLength(1)
    await wait(REFRESH_MS)
    expect(call).toHaveBeenCalledTimes(2)
    call.mockResolvedValue({ ok: false, error: { kind: 'signedOut' } })
    await wait(REFRESH_MS)
    expect(call).toHaveBeenCalledTimes(3)
    await wait(REFRESH_MS * 20)
    expect(call).toHaveBeenCalledTimes(3)

    status.value = 'signedOut'
    await nextTick()
    call.mockResolvedValue(page([at(20)]))
    status.value = 'signedIn'
    await wait()
    expect(logs.error.value).toBeNull()
    expect(logs.lines.value).toHaveLength(1)
    logs.stop()
  })
})

describe('module selection', () => {
  const row = (name: string) => ({ name, status: 'running', commUser: null, stats: null, restarting: false, remarks: '', restartError: '' })
  beforeEach(() => localStorage.clear())

  it('remembers what is hidden, so a new module is visible and a gone one is not sent', () => {
    const modules = ref({ h1: [row('camera'), row('dome')] })
    useLogSelection('Example.org', modules).set(['h1:dome', 'h1:camera'], false)
    const later = useLogSelection('example.org', ref({ h1: [row('camera'), row('focus')] }))
    expect(later.shown.value).toEqual(['h1:focus'])
    later.set(['h1:camera'], true)
    expect(later.shown.value).toEqual(['h1:camera', 'h1:focus'])

    removeLogSelection('example.org')
    expect(useLogSelection('example.org', modules).shown.value).toHaveLength(2)
  })
})

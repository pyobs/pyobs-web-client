import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref } from 'vue'

const call = vi.fn()
const status = ref('signedIn')

vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn(async () => ({ remove: async () => {} })) },
}))
vi.mock('@/composables/useKeycloak', () => ({ useKeycloak: () => ({ status }) }))
vi.mock('@/features/admin/useAdminSite', () => ({
  adminApi: (domain: string) => `https://admin.${domain}/api/`,
  checkAdmin: vi.fn(async () => {}),
}))
vi.mock('@/features/admin/api', async (original) => ({
  ...(await original<typeof import('../features/admin/api')>()),
  call,
}))

const { createSiteCard, useSiteCard, resetSiteCards, dropSiteCard, HUB_POLL_MS, STATUSES_TIMEOUT_MS } = await import('../features/hub/useHub')
const { checkAdmin } = await import('@/features/admin/useAdminSite')
const { loadHubCache, clearHubCache } = await import('../features/hub/hubCache')
const { useSites } = await import('../composables/useSites')
const { isRefused } = await import('../features/hub/siteAccess')

const row = (name: string, state: string) => ({ name, status: state, stats: null, restarting: false, remarks: '', restartError: '' })
const ok = <T,>(value: T) => ({ ok: true as const, value })
const never = () => new Promise(() => {})

function site(hostNames: string[], modules = [row('camera', 'running'), row('focus', 'stopped'), row('_old', 'stopped')]) {
  return (url: string) => {
    if (url.includes('app/me'))
      return ok({ username: 'tim', hosts: hostNames.map((n) => ({ name: n, label: n.toUpperCase() })) })
    return ok(modules)
  }
}

describe('hub site card', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T20:00:00Z'))
    localStorage.clear()
    call.mockReset()
    status.value = 'signedIn'
  })
  afterEach(() => vi.useRealTimers())

  const statusCalls = () => call.mock.calls.filter(([url]) => String(url).includes('statuses')).length
  const meCalls = () => call.mock.calls.filter(([url]) => String(url).includes('app/me')).length

  it('fills the counts over all hosts, leaves out deactivated modules, and caches them', async () => {
    call.mockImplementation(async (url: string) => site(['h', 'r'])(url))
    const card = createSiteCard('a.example')
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.counts.value).toEqual({ total: 4, running: 2, problems: 0, stopped: 2 })
    expect(card.stale.value).toBe(false)
    expect(card.fetchedAt.value).toBe(Date.now())
    expect(loadHubCache()['a.example']?.hosts).toHaveLength(2)
    card.release()
  })

  it('shows the cached state at once, and skips `me` for a known host list', async () => {
    localStorage.setItem(
      'pyobs_hub_cache',
      JSON.stringify({
        'a.example': { hosts: [{ name: 'h', label: 'H', counts: { total: 9, running: 9, problems: 0, stopped: 0 }, at: 1000 }] },
      }),
    )
    call.mockImplementation(async (url: string) => site(['h'])(url))
    const card = createSiteCard('a.example')
    expect(card.counts.value?.running).toBe(9)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(meCalls()).toBe(1)
    expect(card.counts.value?.running).toBe(1)
    card.release()
  })

  it('does not read `me` again at start while the cached host list is fresh, and does when it is old', async () => {
    const cache = (hostsAt?: number) =>
      localStorage.setItem(
        'pyobs_hub_cache',
        JSON.stringify({
          'a.example': {
            ...(hostsAt ? { hostsAt } : {}),
            hosts: [{ name: 'h', label: 'H', counts: { total: 9, running: 9, problems: 0, stopped: 0 }, at: 1000 }],
          },
        }),
      )
    call.mockImplementation(async (url: string) => site(['h'])(url))

    cache(Date.now() - 60_000)
    const fresh = createSiteCard('a.example')
    fresh.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(meCalls()).toBe(0)
    expect(statusCalls()).toBe(1)
    expect(loadHubCache()['a.example']?.hostsAt).toBe(Date.now() - 60_000)
    fresh.release()

    call.mockClear()
    cache(Date.now() - 11 * 60_000)
    const old = createSiteCard('a.example')
    old.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(meCalls()).toBe(1)
    old.release()
  })

  it('drops the card and the cache entry of a removed site', async () => {
    call.mockImplementation(async (url: string) => site(['h'])(url))
    const card = useSiteCard('a.example')
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(loadHubCache()['a.example']).toBeDefined()
    card.release()

    dropSiteCard('a.example')

    expect(loadHubCache()['a.example']).toBeUndefined()
    expect(card.counts.value).toBeNull()
    expect(useSiteCard('a.example')).not.toBe(card)
    resetSiteCards()
  })

  it('keeps the names of the failed modules per host, and caches them', async () => {
    call.mockImplementation(async (url: string) =>
      site(['h'], [row('camera', 'running'), row('focus', 'failed'), row('_old', 'failed')])(url),
    )
    const card = createSiteCard('a.example')
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.hosts.value[0]?.problems).toEqual([{ name: 'focus', status: 'failed' }])
    expect(loadHubCache()['a.example']?.hosts[0]?.problems).toEqual([{ name: 'focus', status: 'failed' }])
    card.release()
  })

  it('uses a longer timeout for statuses', async () => {
    call.mockImplementation(async (url: string) => site(['h'])(url))
    const card = createSiteCard('a.example')
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    const request = call.mock.calls.find(([url]) => String(url).includes('statuses'))?.[2] as { timeoutMs: number }
    expect(request.timeoutMs).toBe(STATUSES_TIMEOUT_MS)
    card.release()
  })

  it('does not wait for a site that never answers: the other card is filled at once', async () => {
    call.mockImplementation((url: string) => (url.includes('dead.example') ? never() : Promise.resolve(site(['h'])(url))))
    const dead = createSiteCard('dead.example')
    const alive = createSiteCard('alive.example')
    dead.acquire()
    alive.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(alive.counts.value?.running).toBe(1)
    expect(dead.counts.value).toBeNull()
    expect(dead.loading.value).toBe(true)
    dead.release()
    alive.release()
  })

  it('keeps the old counts of a host that times out, marks the card stale, and recovers', async () => {
    let timeouts = false
    call.mockImplementation(async (url: string) => {
      if (timeouts && url.includes('host=r')) return { ok: false, error: { kind: 'timeout' } }
      return site(['h', 'r'])(url)
    })
    const card = createSiteCard('a.example')
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    const first = card.fetchedAt.value
    timeouts = true
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS)
    expect(card.counts.value?.total).toBe(4)
    expect(card.hosts.value.find((h) => h.name === 'r')?.error).toEqual({ kind: 'timeout' })
    expect(card.stale.value).toBe(true)
    expect(card.fetchedAt.value).toBe(first)
    timeouts = false
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS * 4)
    expect(card.stale.value).toBe(false)
    card.release()
  })

  it('stops asking after a 403, and after being signed out until the login is back', async () => {
    call.mockImplementation(async () => ({ ok: false, error: { kind: 'forbidden', message: '' } }))
    const card = createSiteCard('a.example')
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.error.value?.kind).toBe('forbidden')
    const calls = call.mock.calls.length
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS * 20)
    expect(call.mock.calls.length).toBe(calls)
    card.release()

    call.mockReset()
    call.mockImplementation(async () => ({ ok: false, error: { kind: 'signedOut' } }))
    const other = createSiteCard('b.example')
    other.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(other.error.value?.kind).toBe('signedOut')
    expect(statusCalls() + meCalls()).toBe(1)
    call.mockImplementation(async (url: string) => site(['h'])(url))
    status.value = 'signedOut'
    await vi.advanceTimersByTimeAsync(0)
    status.value = 'signedIn'
    await vi.advanceTimersByTimeAsync(0)
    expect(other.error.value).toBeNull()
    expect(other.counts.value?.running).toBe(1)
    other.release()
  })

  it('no admin access: keeps reading the rest, remembers it, and asks again with the refresh button and a new login', async () => {
    const weather = vi.fn(async () => new Response('{}', { status: 500 }))
    vi.stubGlobal('fetch', weather)
    useSites().sites.value = { 'a.example': { version: 1, name: 'A', services: [{ type: 'admin', url: 'https://admin.a.example/', api: 'https://admin.a.example/api/' }, { type: 'weather', url: 'https://weather.a.example/', api: 'https://weather.a.example/api/' }] } }
    localStorage.setItem('pyobs_hub_cache', JSON.stringify({ 'a.example': { hosts: [{ name: 'h', label: 'H', counts: { total: 9, running: 9, problems: 0, stopped: 0 }, at: 1000 }] } }))
    call.mockImplementation(async () => ({ ok: false, error: { kind: 'forbidden', message: '' } }))
    const card = createSiteCard('a.example')
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(isRefused('a.example', 'admin')).toBe(true)
    // What was known from before is gone, here and after a restart.
    expect(card.counts.value).toBeNull()
    expect(loadHubCache()['a.example']?.hosts).toEqual([])
    const [admin, rest] = [call.mock.calls.length, weather.mock.calls.length]
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS * 3)
    expect(call.mock.calls.length).toBe(admin)
    expect(weather.mock.calls.length).toBe(rest + 3)

    call.mockImplementation(async (url: string) => site(['h'])(url))
    await card.refresh()
    expect(isRefused('a.example', 'admin')).toBe(false)
    expect(card.counts.value?.running).toBe(1)

    call.mockImplementation(async () => ({ ok: false, error: { kind: 'forbidden', message: '' } }))
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS)
    expect(isRefused('a.example', 'admin')).toBe(true)
    call.mockImplementation(async (url: string) => site(['h'])(url))
    status.value = 'signedOut'
    await vi.advanceTimersByTimeAsync(0)
    status.value = 'signedIn'
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS)
    expect(isRefused('a.example', 'admin')).toBe(false)
    card.release()
    useSites().sites.value = {}
    vi.unstubAllGlobals()
  })

  it('a site that does not answer is not a refusal', async () => {
    call.mockImplementation(async () => ({ ok: false, error: { kind: 'timeout' } }))
    const card = createSiteCard('c.example')
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.error.value?.kind).toBe('timeout')
    expect(isRefused('c.example', 'admin')).toBe(false)
    card.release()
  })

  describe('a login that changes while something is being read', () => {
    let answerWeather = () => {}
    beforeEach(() => {
      useSites().sites.value = { 'a.example': { version: 1, name: 'A', services: [{ type: 'admin', url: 'https://admin.a.example/', api: 'https://admin.a.example/api/' }, { type: 'weather', url: 'https://weather.a.example/', api: 'https://weather.a.example/api/' }] } }
      vi.stubGlobal('fetch', vi.fn(() => new Promise((r) => (answerWeather = () => r(new Response('{}', { status: 500 }))))))
    })
    afterEach(() => {
      useSites().sites.value = {}
      vi.unstubAllGlobals()
    })

    it('sign-in: everything is read again at once, and the answers from before do not count', async () => {
      status.value = 'signedOut'
      call.mockImplementation(async () => ({ ok: false, error: { kind: 'signedOut' } }))
      const card = createSiteCard('a.example')
      card.acquire()
      await vi.advanceTimersByTimeAsync(0)
      const late = answerWeather
      expect(card.refreshing.value).toBe(true)
      call.mockImplementation(async (url: string) => site(['h'])(url))
      status.value = 'signedIn'
      await vi.advanceTimersByTimeAsync(0)
      expect(card.error.value).toBeNull()
      expect(card.counts.value?.running).toBe(1)
      late()
      await vi.advanceTimersByTimeAsync(0)
      expect(card.weatherError.value).toBeNull()
      expect(card.refreshing.value).toBe(true)
      answerWeather()
      await vi.advanceTimersByTimeAsync(0)
      expect(card.weatherError.value).not.toBeNull()
      expect(card.refreshing.value).toBe(false)
      card.release()
    })

    it('sign-out: what was being read does not come back, on the card or in the cache', async () => {
      const waiting: (() => void)[] = []
      call.mockImplementation(async (url: string) => {
        if (String(url).includes('statuses')) await new Promise<void>((r) => waiting.push(r))
        return site(['h'])(url)
      })
      const card = useSiteCard('a.example')
      card.acquire()
      await vi.advanceTimersByTimeAsync(0)
      expect(waiting).toHaveLength(1)
      clearHubCache()
      status.value = 'signedOut'
      waiting.forEach((answer) => answer())
      answerWeather()
      await vi.advanceTimersByTimeAsync(0)
      expect(card.counts.value).toBeNull()
      expect(card.hosts.value).toEqual([])
      expect(loadHubCache()['a.example']).toBeUndefined()
      resetSiteCards()
    })
  })

  it('backs off after errors, up to five minutes', async () => {
    call.mockImplementation(async () => ({ ok: false, error: { kind: 'timeout' } }))
    const card = createSiteCard('a.example')
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(meCalls()).toBe(1)
    // the first retry comes after 30 s, the next after 60 s
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS - 1)
    expect(meCalls()).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(meCalls()).toBe(2)
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS * 2 - 1)
    expect(meCalls()).toBe(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(meCalls()).toBe(3)
    card.release()
  })

  it('asks for the capability again at once when the refresh button is used', async () => {
    call.mockImplementation(async (url: string) => site(['h'])(url))
    const card = createSiteCard('a.example')
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(vi.mocked(checkAdmin)).toHaveBeenLastCalledWith('a.example', { force: false })
    await card.refresh()
    expect(vi.mocked(checkAdmin)).toHaveBeenLastCalledWith('a.example', { force: true })
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS)
    expect(vi.mocked(checkAdmin)).toHaveBeenLastCalledWith('a.example', { force: false })
    card.release()
  })

  it('does not write the old counts back to the cache after a sign-out (app stays alive on the phone)', async () => {
    call.mockImplementation(async (url: string) => site(['h'])(url))
    const card = createSiteCard('a.example')
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(loadHubCache()['a.example']).toBeDefined()

    // What logout() does, then the next read finds the user signed out.
    clearHubCache()
    status.value = 'signedOut'
    call.mockImplementation(async () => ({ ok: false, error: { kind: 'signedOut' } }))
    await card.refresh()

    expect(card.error.value?.kind).toBe('signedOut')
    expect(loadHubCache()).toEqual({})
    card.release()
  })

  it('empties the cards in memory when the cache is cleared (sign-out)', async () => {
    call.mockImplementation(async (url: string) => site(['h'])(url))
    const card = useSiteCard('a.example')
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.counts.value?.running).toBe(1)

    clearHubCache()

    expect(card.counts.value).toBeNull()
    expect(card.hosts.value).toEqual([])
    expect(card.observation.value).toBeNull()
    expect(card.weather.value).toBeNull()
    resetSiteCards()
  })
})

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import './seedLoginServer'
import { ref } from 'vue'

const call = vi.fn()
const fetchCurrentAndNext = vi.fn()
const fetchTaskName = vi.fn()
const fetchIsSuperuser = vi.fn()
const status = ref('signedIn')
const PORTAL = 'https://observe.iag50srv.astro.physik.uni-goettingen.de/api/'
const DOMAIN = 'iag50srv.astro.physik.uni-goettingen.de'
let services: { type: string; url: string; api?: string }[] = []

vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async () => ({ remove: async () => {} })) } }))
vi.mock('@/composables/useKeycloak', () => ({ useKeycloak: () => ({ status }) }))
vi.mock('@/composables/useSites', () => ({
  useSites: () => ({ getSite: () => ({ site: { services } }), ensureSite: async () => {} }),
}))
vi.mock('@/features/admin/useAdminSite', () => ({
  adminApi: () => `https://admin.${DOMAIN}/api/`,
  checkAdmin: vi.fn(async () => {}),
}))
vi.mock('@/features/admin/api', async (original) => ({ ...(await original<typeof import('../features/admin/api')>()), call }))
vi.mock('@/features/hub/portalApi', async (original) => ({
  ...(await original<typeof import('../features/hub/portalApi')>()),
  fetchCurrentAndNext,
  fetchTaskName,
  fetchIsSuperuser,
}))

const { createSiteCard, resetSiteCards, HUB_POLL_MS } = await import('../features/hub/useHub')
const { loadHubCache } = await import('../features/hub/hubCache')

const row = (name: string, state: string) => ({ name, status: state, stats: null, restarting: false, remarks: '', restartError: '' })
const obs = (task: string, start: number, end: number) => ({ id: '1', task, start, end, state: 'pending' as const })
const T0 = Date.parse('2026-12-09T20:00:00Z')

const admin = { type: 'admin', url: `https://admin.${DOMAIN}/`, api: `https://admin.${DOMAIN}/api/` }
const portal = { type: 'portal', url: `https://observe.${DOMAIN}/`, api: PORTAL }

describe('hub card, portal part', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    localStorage.clear()
    resetSiteCards()
    for (const m of [call, fetchCurrentAndNext, fetchTaskName, fetchIsSuperuser]) m.mockReset()
    status.value = 'signedIn'
    services = [admin, portal]
    call.mockImplementation(async (url: string) =>
      url.includes('app/me') ? { ok: true, value: { username: 't', hosts: [{ name: 'h', label: 'H' }] } } : { ok: true, value: [row('cam', 'running')] },
    )
    fetchTaskName.mockImplementation(async (_api: string, code: string) => ({ ok: true, value: `Name of ${code}` }))
    fetchIsSuperuser.mockResolvedValue({ ok: true, value: true })
  })
  afterEach(() => vi.useRealTimers())

  it('shows the running and the next observation with task names, and caches them', async () => {
    fetchCurrentAndNext.mockResolvedValue({
      ok: true,
      value: { current: obs('M31', T0 - 600_000, T0 + 600_000), next: obs('M33', T0 + 1_800_000, T0 + 3_600_000) },
    })
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.hasPortal.value).toBe(true)
    expect(card.observation.value?.current).toMatchObject({ task: 'M31', name: 'Name of M31', end: T0 + 600_000 })
    expect(card.observation.value?.next).toMatchObject({ task: 'M33', name: 'Name of M33' })
    expect(card.counts.value?.running).toBe(1)
    expect(loadHubCache()[DOMAIN]?.observation?.next?.name).toBe('Name of M33')
    // names are asked once per code, not on every poll
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS)
    expect(fetchTaskName).toHaveBeenCalledTimes(2)
    card.release()
  })

  it('asks the portal who the user is only when there is nothing to show, once', async () => {
    fetchCurrentAndNext.mockResolvedValue({ ok: true, value: { current: null, next: null } })
    fetchIsSuperuser.mockResolvedValue({ ok: true, value: false })
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.observation.value).toMatchObject({ current: null, next: null, superuser: false })
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS)
    expect(fetchIsSuperuser).toHaveBeenCalledTimes(1)
    card.release()
  })

  it('does not touch the module counts when the portal says no access, and stops asking until refresh', async () => {
    fetchCurrentAndNext.mockResolvedValue({ ok: false, error: 'noAccess' })
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.portalError.value).toBe('noAccess')
    expect(card.counts.value?.running).toBe(1)
    expect(card.error.value).toBeNull()
    expect(card.stale.value).toBe(false)
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS * 3)
    expect(fetchCurrentAndNext).toHaveBeenCalledTimes(1)
    await card.refresh()
    expect(fetchCurrentAndNext).toHaveBeenCalledTimes(2)
    card.release()
  })

  it('keeps the last observation when the portal does not answer, and recovers', async () => {
    fetchCurrentAndNext.mockResolvedValueOnce({ ok: true, value: { current: null, next: obs('M33', T0 + 60_000, T0 + 120_000) } })
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    fetchCurrentAndNext.mockResolvedValue({ ok: false, error: 'timeout' })
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS)
    expect(card.portalError.value).toBe('timeout')
    expect(card.observation.value?.next?.task).toBe('M33')
    fetchCurrentAndNext.mockResolvedValue({ ok: true, value: { current: null, next: null } })
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS)
    expect(card.portalError.value).toBeNull()
    expect(card.observation.value?.next).toBeNull()
    card.release()
  })

  it('does not hold up the module counts while the portal never answers', async () => {
    fetchCurrentAndNext.mockImplementation(() => new Promise(() => {}))
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.counts.value?.running).toBe(1)
    expect(card.observation.value).toBeNull()
    card.release()
  })

  it('has no portal part, and asks nothing, for a site without a portal service', async () => {
    services = [admin]
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.hasPortal.value).toBe(false)
    expect(fetchCurrentAndNext).not.toHaveBeenCalled()
    card.release()
  })

  it('works for a site with only a portal: no module counts, no admin error', async () => {
    services = [portal]
    fetchCurrentAndNext.mockResolvedValue({ ok: true, value: { current: null, next: null } })
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.counts.value).toBeNull()
    expect(card.error.value).toBeNull()
    expect(call).not.toHaveBeenCalled()
    expect(card.observation.value).not.toBeNull()
    card.release()
  })

  it('asks again after the login comes back', async () => {
    fetchCurrentAndNext.mockResolvedValue({ ok: false, error: 'signedOut' })
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.portalError.value).toBe('signedOut')
    fetchCurrentAndNext.mockResolvedValue({ ok: true, value: { current: null, next: null } })
    status.value = 'signedOut'
    await vi.advanceTimersByTimeAsync(0)
    status.value = 'signedIn'
    await vi.advanceTimersByTimeAsync(0)
    expect(card.portalError.value).toBeNull()
    card.release()
  })
})

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref } from 'vue'

const call = vi.fn()
const fetchRoofs = vi.fn()
const status = ref('signedIn')
const DOMAIN = 'iag50srv.astro.physik.uni-goettingen.de'

vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async () => ({ remove: async () => {} })) } }))
vi.mock('@/composables/useKeycloak', () => ({ useKeycloak: () => ({ status }) }))
vi.mock('@/composables/useSites', () => ({
  useSites: () => ({
    getSite: () => ({ site: { services: [{ type: 'admin', url: `https://admin.${DOMAIN}/`, api: `https://admin.${DOMAIN}/api/` }] } }),
    ensureSite: async () => {},
  }),
}))
vi.mock('@/features/admin/useAdminSite', () => ({
  adminApi: () => `https://admin.${DOMAIN}/api/`,
  checkAdmin: vi.fn(async () => {}),
}))
vi.mock('@/features/admin/api', async (original) => ({ ...(await original<typeof import('../features/admin/api')>()), call }))
vi.mock('@/features/hub/roofApi', async (original) => ({
  ...(await original<typeof import('../features/hub/roofApi')>()),
  fetchRoofs,
}))

const { createSiteCard, resetSiteCards, HUB_POLL_MS } = await import('../features/hub/useHub')
const { loadHubCache } = await import('../features/hub/hubCache')

const T0 = Date.parse('2026-12-09T20:00:00Z')
const seen = (name: string, motion: string | null) => ({
  ok: true as const,
  value: [{ name, motion, updated: motion ? T0 - 1000 : null }],
})

describe('hub card, roof part', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    localStorage.clear()
    resetSiteCards()
    call.mockReset()
    fetchRoofs.mockReset()
    status.value = 'signedIn'
    call.mockImplementation(async (url: string) =>
      url.includes('app/me')
        ? { ok: true, value: { username: 't', hosts: [{ name: 'h', label: 'H' }] } }
        : { ok: true, value: [{ name: 'roof', status: 'running', stats: null, restarting: false, remarks: '', restartError: '' }] },
    )
  })
  afterEach(() => vi.useRealTimers())

  it('asks every host and caches the roofs', async () => {
    fetchRoofs.mockResolvedValue(seen('roof', 'parked'))
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchRoofs).toHaveBeenCalledWith(`https://admin.${DOMAIN}/api/`, 'h')
    expect(card.roofs.value).toEqual([{ host: 'h', name: 'roof', motion: 'parked', updated: T0 - 1000, at: T0 }])
    expect(loadHubCache()[DOMAIN]?.roofs).toHaveLength(1)
    card.release()
  })

  it('a web-admin without state/ gives no roof row', async () => {
    fetchRoofs.mockResolvedValue({ ok: false, unsupported: true, error: { kind: 'server', status: 404, message: '' } })
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.roofs.value).toEqual([])
    expect(card.counts.value?.running).toBe(1)
    card.release()
  })

  it('keeps the last state when a host does not answer', async () => {
    fetchRoofs.mockResolvedValueOnce(seen('roof', 'parked'))
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    fetchRoofs.mockResolvedValue({ ok: false, unsupported: false, error: { kind: 'timeout' } })
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS)
    expect(card.roofs.value[0]).toMatchObject({ name: 'roof', motion: 'parked', at: T0 })
    card.release()
  })

  it('a roof that is no longer listed stays, without a state', async () => {
    fetchRoofs.mockResolvedValueOnce(seen('roof', 'parked'))
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    fetchRoofs.mockResolvedValue({ ok: true, value: [] })
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS)
    expect(card.roofs.value).toMatchObject([{ name: 'roof', motion: null, updated: null }])
    card.release()
  })

  it('a throwing roof fetch does not hurt the module counts', async () => {
    fetchRoofs.mockRejectedValue(new Error('boom'))
    const card = createSiteCard(DOMAIN)
    card.acquire()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.counts.value?.running).toBe(1)
    expect(card.error.value).toBeNull()
    card.release()
  })
})

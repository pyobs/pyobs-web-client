import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { SiteInfo } from '../utils/siteInfo'

// An account without web-admin: what the portal's `status/` says about the telescope and its roof.

const DOMAIN = 'monet.saao.ac.za'
const API = `https://observe.${DOMAIN}/api/`
const T0 = Date.parse('2026-12-09T20:00:00Z')
const status = ref('signedIn')
const site = {
  version: 1,
  name: 'MONET South',
  location: { latitude: -32.4, longitude: 20.8, elevation: 1800, timezone: 'UTC' },
  services: [
    { type: 'admin', url: `https://admin.${DOMAIN}/`, api: `https://admin.${DOMAIN}/api/` },
    { type: 'portal', url: `https://observe.${DOMAIN}/`, api: API },
  ],
} as unknown as SiteInfo
let listed = site

const call = vi.fn()
const fetchRoofs = vi.fn()
const keycloakFetch = vi.fn()
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async () => ({ remove: async () => {} })) } }))
vi.mock('@/composables/useKeycloak', () => ({ useKeycloak: () => ({ status }) }))
vi.mock('@/composables/useSites', () => ({ useSites: () => ({ getSite: () => ({ site: listed }), ensureSite: async () => {} }) }))
vi.mock('@/utils/tokenDestinations', () => ({ mayReceiveToken: () => true }))
vi.mock('@/utils/keycloakFetch', () => ({ keycloakFetch }))
vi.mock('@/features/admin/useAdminSite', () => ({ adminApi: () => `https://admin.${DOMAIN}/api/`, checkAdmin: vi.fn(async () => {}) }))
vi.mock('@/features/admin/api', async (original) => ({ ...(await original<typeof import('../features/admin/api')>()), call }))
vi.mock('@/features/hub/roofApi', async (original) => ({ ...(await original<typeof import('../features/hub/roofApi')>()), fetchRoofs }))

const { createSiteCard, resetSiteCards, HUB_POLL_MS } = await import('../features/hub/useHub')
const { useSiteStatus } = await import('../features/hub/siteStatus')
const { parseStatus } = await import('../features/hub/portalApi')
const { clearHubCache } = await import('../features/hub/hubCache')

const iso = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString()
const other = { state: 'observing', until: iso(100), task: null }
const roof = { name: 'roof', state: 'closed', updated: iso(-9999) }
let answer: { status: number; data: unknown }
let observations: object[]
let asked: string[]

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
  localStorage.clear()
  clearHubCache()
  resetSiteCards()
  status.value = 'signedIn'
  listed = site
  observations = []
  asked = []
  answer = { status: 200, data: { telescope: other, roofs: [roof] } }
  call.mockReset().mockResolvedValue({ ok: false, error: { kind: 'forbidden', message: 'no' } })
  fetchRoofs.mockReset()
  keycloakFetch.mockReset().mockImplementation(async (url: string) => {
    const path = url.slice(API.length)
    asked.push(path.split('?')[0]!)
    const ok = (data: unknown) => ({ status: 200, data, available: true, timedOut: false })
    if (path.startsWith('status/')) return { ...answer, available: true, timedOut: false }
    if (path.startsWith('me/')) return ok({ is_superuser: false })
    if (path.startsWith('tasks/')) return ok({ name: 'Mine' })
    const state = new URL(url).searchParams.get('state')
    return ok({ results: observations.filter((o) => (o as { state: string }).state === state) })
  })
})
afterEach(() => vi.useRealTimers())

async function open() {
  const card = createSiteCard(DOMAIN)
  card.acquire()
  await vi.advanceTimersByTimeAsync(0)
  const lines = () => {
    const s = useSiteStatus({ card, site, now: Date.now() })
    return [s.observationLine.value?.text, ...s.roofLines.value.map((r) => r.text)]
  }
  return { card, lines }
}
const observation = (state: string, start: number, end: number) => ({ id: 1, task: 'M31', state, start: iso(start), end: iso(end) })

describe('an account without web-admin', () => {
  it('sees the roof, and that the telescope observes for someone else', async () => {
    const { card, lines } = await open()
    expect(lines()).toEqual(['Observing for another project (until 21:40)', 'Roof: closed'])
    expect(fetchRoofs).not.toHaveBeenCalled()
    card.release()
  })

  it('sees a reservation, and its own next observation too', async () => {
    answer.data = { telescope: { state: 'reserved', until: iso(60) }, roofs: [] }
    observations = [observation('pending', 120, 130)]
    const { card, lines } = await open()
    expect(lines()).toEqual(['Reserved until 21:00, next: Mine at 22:00'])
    card.release()
  })

  it('its own running observation is named as before', async () => {
    answer.data = { telescope: { state: 'observing', until: iso(10), task: { id: 'M31', name: 'Mine' } }, roofs: null }
    observations = [observation('in_progress', -5, 10)]
    const { card, lines } = await open()
    expect(lines()).toEqual(['Now: Mine (until 20:10)'])
    card.release()
  })

  it('an end that has passed is left out, a reservation is over then', async () => {
    answer.data = { telescope: { ...other, until: iso(-5) }, roofs: [] }
    const first = await open()
    expect(first.lines()).toEqual(['Observing for another project'])
    first.card.release()
    answer.data = { telescope: { state: 'reserved', until: iso(-1) }, roofs: [] }
    const second = await open()
    expect(second.lines()).toEqual(['No observation visible to you'])
    second.card.release()
  })

  it('an idle telescope and an older portal: as before', async () => {
    for (const next of [{ status: 200, data: { telescope: { state: 'idle' }, roofs: [] } }, { status: 404, data: null }]) {
      answer = next
      const { card, lines } = await open()
      expect(lines()).toEqual(['No observation visible to you'])
      expect(card.portalError.value).toBeNull()
      card.release()
    }
  })

  it('what is old is not shown as the state now', async () => {
    const { card, lines } = await open()
    answer = { status: 500, data: null }
    await vi.advanceTimersByTimeAsync(HUB_POLL_MS)
    expect(lines()).toEqual(['Observing for another project (until 21:40)', 'Roof: closed'])
    await vi.advanceTimersByTimeAsync(11 * 60_000)
    expect(lines()[0]).toBe('No observation visible to you')
    expect(lines()[1]).toMatch(/^Roof: unknown/)
    card.release()
  })

  it('a site without web-admin is asked too', async () => {
    listed = { ...site, services: site.services.filter((s) => s.type === 'portal') }
    const { card, lines } = await open()
    expect(lines()[1]).toBe('Roof: closed')
    card.release()
  })

  it('with access given later, web-admin tells about the roof', async () => {
    const { card, lines } = await open()
    call.mockImplementation(async (url: string) =>
      url.includes('app/me') ? { ok: true, value: { username: 't', hosts: [{ name: 'h', label: 'H' }] } } : { ok: true, value: [] },
    )
    fetchRoofs.mockResolvedValue({ ok: true, value: [{ name: 'roof', motion: 'positioned', updated: T0 }] })
    asked.length = 0
    await card.refresh()
    expect(lines()).toEqual(['No observation visible to you', 'Roof: open'])
    expect(asked).not.toContain('status/')
    card.release()
  })

  it('nothing of it is left after signing out', async () => {
    const { card } = await open()
    card.forget()
    expect(card.telescope.value).toBeNull()
    expect(card.roofs.value).toEqual([])
    card.release()
  })
})

describe('the answer of status/', () => {
  it('is refused if it does not fit', () => {
    for (const raw of [null, [], {}, { telescope: {} }, { telescope: { state: 'new' } }, { telescope: { state: 'observing' } }, { telescope: { state: 'reserved', until: 'x' } }]) {
      expect(parseStatus(raw), JSON.stringify(raw)).toBeNull()
    }
  })
  it('keeps what it knows', () => {
    expect(parseStatus({ telescope: { state: 'idle' }, roofs: [{ name: 'a', state: 'new' }, { state: 'open' }, 1] })).toEqual({
      telescope: { state: 'idle', until: null, task: null },
      roofs: [{ name: 'a', state: 'unknown' }],
    })
    expect(parseStatus({ telescope: { state: 'idle' }, roofs: null })?.roofs).toBeNull()
  })
})

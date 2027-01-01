import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref, shallowRef } from 'vue'
import type { Router } from 'vue-router'

const SITE = 'north.example'
const OTHER = 'south.example'
const status = ref('signedOut')
const username = ref('')
const token = ref<string | null>(null)
const tapped = shallowRef<{ data: unknown } | null>(null)
const renewToken = vi.fn(async () => {})
const sites = ref([SITE])
const saved = ref([{ domain: SITE }, { domain: OTHER }])
let listener: (state: { isActive: boolean }) => void = () => {}
const requests: { site: string; path: string; method: string; body?: unknown }[] = []
let answer: (site: string, path: string, method: string, body: unknown) => unknown

vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async (_: string, f: typeof listener) => void (listener = f)) } }))
vi.mock('@/composables/useKeycloak', () => ({ useKeycloak: () => ({ status, username }) }))
vi.mock('@/composables/usePushNotifications', () => ({ usePushNotifications: () => ({ token, tapped, renewToken }) }))
vi.mock('@/composables/useSiteList', () => ({ useSiteList: () => ({ sites: saved }) }))
vi.mock('@/composables/useSites', () => ({ useSites: () => ({ getSite: () => ({ site: { name: 'North' } }) }) }))
vi.mock('@/features/hub/appOnly', () => ({ appFeatures: () => true }))
vi.mock('@/features/hub/useHubSites', () => ({ useHubSites: () => ({ sites }) }))
vi.mock('@/composables/usePortalAdapter', () => ({
  portalAdapterOf: async (site: string) => ({
    signedIn: () => true,
    request: async (path: string, options: { method?: string; body?: unknown } = {}) => {
      const method = options.method ?? 'GET'
      requests.push({ site, path, method, body: options.body })
      return answer(site, path, method, options.body)
    },
  }),
}))

const settings = (over: object = {}) => ({
  available: true,
  events: { started: false, completed: true, failed: true, aborted: true },
  projects: [{ code: 'a', name: 'A', muted: false }, { code: 'b', name: 'B', muted: true }],
  ...over,
})
const ok = (data: unknown) => ({ status: 200, data, available: true })
const gone = { status: 204, data: null, available: false }
const offline = { status: 0, data: null, available: false }
const push = vi.fn()
const router = { isReady: async () => {}, push } as unknown as Router
const settle = () => vi.advanceTimersByTimeAsync(0)
const sent = (path: string) => requests.filter((r) => r.path === path)

// Each test has modules of its own. Those of the one before must not listen any more.
let scope = effectScope()

async function start() {
  vi.resetModules()
  const { usePortalNotifications } = await import('../features/notifications/usePortalNotifications')
  const notifications = usePortalNotifications()
  scope.run(() => notifications.initialize(router))
  await settle()
  return notifications
}
async function signOut() {
  const { runBeforeLogout } = await import('../utils/beforeLogout')
  await runBeforeLogout()
  status.value = 'signedOut'
  username.value = ''
  await settle()
}
const signIn = (name: string) => {
  username.value = name
  status.value = 'signedIn'
  return settle()
}
const registry = () => JSON.parse(localStorage.getItem('pyobs_portal_devices') ?? '{}')
const stale = () => localStorage.getItem('pyobs_push_stale_token')

describe('notifications from the portals', () => {
  beforeEach(() => {
    scope = effectScope()
    vi.useFakeTimers()
    localStorage.clear()
    requests.length = 0
    push.mockReset()
    renewToken.mockReset().mockResolvedValue(undefined)
    status.value = 'signedIn'
    username.value = 'ada'
    token.value = 't1'
    tapped.value = null
    sites.value = [SITE]
    answer = (_site, path) => (path === 'notifications/' ? ok(settings()) : gone)
  })
  afterEach(() => {
    scope.stop()
    vi.useRealTimers()
  })

  it('registers the device once, with the site and its name', async () => {
    const { available } = await start()
    expect(available.value).toBe(true)
    expect(sent('push_devices/').map((r) => r.body)).toEqual([{ token: 't1', site: SITE, site_name: 'North' }])
    listener({ isActive: true })
    await settle()
    expect(sent('push_devices/')).toHaveLength(1)
  })

  it('waits for the login and the token', async () => {
    status.value = 'signedOut'
    username.value = ''
    token.value = null
    await start()
    expect(requests).toEqual([])
    await signIn('ada')
    expect(sent('push_devices/')).toHaveLength(0)
    token.value = 't1'
    await settle()
    expect(sent('push_devices/')).toHaveLength(1)
  })

  it.each([
    ['is too old', { status: 404, data: {}, available: true }],
    ['has no key to send with', ok(settings({ available: false }))],
    ['refuses the account', { status: 403, data: {}, available: true }],
  ])('leaves a portal alone that %s', async (_, response) => {
    answer = () => response
    const { available } = await start()
    expect(available.value).toBe(false)
    expect(sent('push_devices/')).toHaveLength(0)
    expect(registry()).toEqual({})
  })

  it('tries again when the app comes back', async () => {
    answer = () => offline
    await start()
    answer = (_site, path) => (path === 'notifications/' ? ok(settings()) : gone)
    listener({ isActive: true })
    await settle()
    expect(sent('push_devices/')).toHaveLength(1)
  })

  it('notices a key that the portal got later', async () => {
    answer = () => ok(settings({ available: false }))
    const { available } = await start()
    answer = (_site, path) => (path === 'notifications/' ? ok(settings()) : gone)
    listener({ isActive: true })
    await settle()
    expect(available.value).toBe(true)
    expect(sent('push_devices/')).toHaveLength(1)
  })

  it('signing out removes the device', async () => {
    await start()
    await signOut()
    expect(sent('push_devices/remove/').map((r) => r.body)).toEqual([{ token: 't1' }])
    expect(registry()).toEqual({})
    expect(stale()).toBeNull()
    expect(renewToken).not.toHaveBeenCalled()
  })

  it('without a connection, signing out goes on and the token is replaced', async () => {
    await start()
    answer = () => offline
    await signOut()
    expect(registry()).toEqual({})
    expect(stale()).toBe('t1')
    expect(renewToken).toHaveBeenCalledTimes(1)
    // It didn't work: again at the next chance.
    listener({ isActive: true })
    expect(renewToken).toHaveBeenCalledTimes(2)
    token.value = 't2'
    await settle()
    expect(stale()).toBeNull()
  })

  it('a portal that does not answer holds up signing out for 5 s at most', async () => {
    await start()
    answer = () => new Promise(() => {})
    const { runBeforeLogout } = await import('../utils/beforeLogout')
    let done = false
    void runBeforeLogout().then(() => (done = true))
    await vi.advanceTimersByTimeAsync(4_900)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(done).toBe(true)
    expect(stale()).toBe('t1')
  })

  it('a registration without an answer is removed too', async () => {
    answer = (_site, path) => (path === 'notifications/' ? ok(settings()) : path === 'push_devices/' ? offline : gone)
    await start()
    await signOut()
    expect(sent('push_devices/remove/')).toHaveLength(1)
  })

  it('replaces the token if another account signs in after a login that just ended', async () => {
    await start()
    status.value = 'signedOut'
    username.value = ''
    await settle()
    expect(stale()).toBeNull()
    await signIn('ben')
    expect(stale()).toBe('t1')
    expect(renewToken).toHaveBeenCalled()
    token.value = 't2'
    await settle()
    expect(stale()).toBeNull()
    expect(registry()).toEqual({ [SITE]: { user: 'ben', token: 't2' } })
  })

  it('removes the device from a site that is not in the list any more', async () => {
    localStorage.setItem('pyobs_portal_devices', JSON.stringify({ 'old.example': { user: 'ada', token: 't1' } }))
    await start()
    expect(sent('push_devices/remove/').map((r) => r.site)).toEqual(['old.example'])
    expect(Object.keys(registry())).toEqual([SITE])
  })

  it('saves a change, and takes it back if the portal refuses', async () => {
    const { states, save } = await start()
    answer = (_site, _path, method, body) => (method === 'PATCH' ? ok(settings({ events: { ...settings().events, ...(body as { events: object }).events } })) : ok(settings()))
    expect(await save(SITE, { events: { started: true } })).toBe(true)
    expect(states.value[SITE]?.settings?.events.started).toBe(true)
    answer = (_site, _path, method) => (method === 'PATCH' ? { status: 400, data: {}, available: true } : ok(settings()))
    const saving = save(SITE, { muted: ['a', 'b'] })
    expect(states.value[SITE]?.settings?.projects.map((p) => p.muted)).toEqual([true, true])
    expect(await saving).toBe(false)
    expect(states.value[SITE]?.settings?.projects.map((p) => p.muted)).toEqual([false, true])
  })

  const switches = () => import('../features/notifications/switches')

  it('a site that is switched off loses the device, and gets it back', async () => {
    sites.value = [SITE, OTHER]
    await start()
    const { setSiteOn } = await switches()
    setSiteOn(SITE, false)
    await settle()
    expect(sent('push_devices/remove/').map((r) => r.site)).toEqual([SITE])
    expect(Object.keys(registry())).toEqual([OTHER])
    setSiteOn(SITE, true)
    await settle()
    expect(sent('push_devices/').map((r) => r.site)).toEqual([SITE, OTHER, SITE])
    expect(stale()).toBeNull()
  })

  it('tries again later if the portal could not be told', async () => {
    await start()
    const { setSiteOn } = await switches()
    answer = () => offline
    setSiteOn(SITE, false)
    await settle()
    expect(Object.keys(registry())).toEqual([SITE])
    answer = (_site, path) => (path === 'notifications/' ? ok(settings()) : gone)
    listener({ isActive: true })
    await settle()
    expect(registry()).toEqual({})
  })

  it('registers again after a removal without an answer', async () => {
    await start()
    const { setSiteOn } = await switches()
    answer = () => offline
    setSiteOn(SITE, false)
    await settle()
    answer = (_site, path) => (path === 'notifications/' ? ok(settings()) : gone)
    setSiteOn(SITE, true)
    await settle()
    expect(sent('push_devices/')).toHaveLength(2)
  })

  it('a phone that is switched off is removed everywhere, also after a restart', async () => {
    sites.value = [SITE, OTHER]
    await start()
    const { setPhoneOn } = await switches()
    setPhoneOn(false)
    await settle()
    expect(sent('push_devices/remove/').map((r) => r.site).sort()).toEqual([SITE, OTHER])
    expect(registry()).toEqual({})
    scope.stop()
    scope = effectScope()
    requests.length = 0
    await start()
    expect(sent('push_devices/')).toHaveLength(0)
  })

  it('a tap opens the observation', async () => {
    await start()
    tapped.value = { data: { type: 'observation', site: SITE, observation: '42', event: 'failed' } }
    await settle()
    expect(push).toHaveBeenCalledWith(`/portal/${SITE}/observations/42/frames`)
  })

  it.each([
    ['from a site that is not in the app', { type: 'observation', site: 'evil.example', observation: '42' }],
    ['with something else than a number', { type: 'observation', site: SITE, observation: '../../x' }],
    ['of the XMPP side', { title: 'x' }],
    ['without data', undefined],
  ])('a tap on a message %s leads nowhere', async (_, data) => {
    await start()
    tapped.value = { data }
    await settle()
    expect(push).not.toHaveBeenCalled()
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref, type App } from 'vue'

const SITE = 'north.example'
const status = ref('signedIn')
const sites = ref([SITE])
const logins = ref<string[]>([])
const states = ref<Record<string, object>>({})
const moduleSites = ref<string[]>([])
const xmppStatus = ref('disconnected')
const jid = ref('')
const registrationError = ref<string | null>(null)

vi.mock('vue-router', () => ({ useRouter: () => ({}), useRoute: () => ({ fullPath: '/notifications', params: {} }) }))
vi.mock('@/composables/useKeycloak', () => ({ useKeycloak: () => ({ status }) }))
vi.mock('@/composables/usePushNotifications', () => ({
  PUSH_NOT_ON_IOS: 'ios',
  usePushNotifications: () => ({ registrationError, moduleSites }),
}))
vi.mock('@/composables/useSites', () => ({ useSites: () => ({ getSite: (d: string) => ({ site: { name: `Site ${d}` } }), ensureSite: async () => {} }) }))
vi.mock('@/features/hub/useHubSites', () => ({ useHubSites: () => ({ sites, domains: sites }) }))
vi.mock('@/composables/useXmpp', () => ({ useXmpp: () => ({ status: xmppStatus, jid }) }))
vi.mock('@/composables/useSiteList', () => ({ domainOf: (j: string) => j.split('/')[0]!.split('@')[1] ?? '', useSiteList: () => ({ loginsOf: (d: string) => logins.value.filter((l) => l.endsWith(`@${d}`)) }) }))
vi.mock('@/features/notifications/usePortalNotifications', () => ({ usePortalNotifications: () => ({ states, reload: async () => {}, save: async () => true }) }))
vi.mock('@/components/notifications/ModuleNotifications.vue', () => ({
  default: defineComponent({ props: ['domain'], setup: (p) => () => h('div', { 'data-testid': 'notifications-modules' }, `modules of ${p.domain}`) }),
}))
vi.mock('@/components/ConnectionIndicator.vue', () => ({ default: defineComponent(() => () => null) }))
vi.mock('@/components/AccountSection.vue', () => ({ default: defineComponent(() => () => h('div', 'account')) }))
const { default: NotificationsView } = await import('../views/NotificationsView.vue')

const portal = { settings: { available: true, events: { started: false, completed: true, failed: true, aborted: true }, projects: [] }, error: null, saving: false }
let app: App
let root: HTMLElement
async function show() {
  root = document.body.appendChild(document.createElement('div'))
  app = createApp(NotificationsView)
  app.mount(root)
  await nextTick()
  await nextTick()
}
const find = (id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const modules = () => find('notifications-modules')

describe('NotificationsView', () => {
  beforeEach(() => {
    status.value = 'signedIn'
    sites.value = [SITE]
    states.value = { [SITE]: portal }
    moduleSites.value = []
    logins.value = []
    xmppStatus.value = 'disconnected'
    jid.value = ''
  })
  afterEach(() => {
    app.unmount()
    root.remove()
  })

  it('says on iOS that nothing arrives there yet', async () => {
    registrationError.value = 'ios'
    await show()
    expect(find('notifications-phone')?.textContent).toContain('iPhone and iPad')
    registrationError.value = null
  })

  it('has only the observations for someone without an XMPP login', async () => {
    await show()
    expect(root.textContent).toContain('Observations of your projects')
    expect(modules()).toBeNull()
  })

  it('has the errors of the modules below the observations', async () => {
    moduleSites.value = [SITE]
    await show()
    expect(root.textContent).toContain('Observations of your projects')
    expect(modules()!.textContent).toBe(`modules of ${SITE}`)
  })

  it('shows a site that only has modules, also without a pyobs login', async () => {
    status.value = 'signedOut'
    sites.value = []
    states.value = {}
    moduleSites.value = ['south.example']
    await show()
    expect(find('notifications-south.example')!.textContent).toContain('Site south.example')
    expect(root.textContent).not.toContain('Observations of your projects')
    expect(find('notifications-sign-in')).toBeNull()
  })

  const missing = () => find('notifications-missing')?.textContent

  it.each([
    ['can not send', { settings: { ...portal.settings, available: false }, error: null, saving: false }, "The portal of this site can't send notifications yet."],
    ['is too old', { settings: null, error: { kind: 'notFound' }, saving: false }, "The portal of this site can't send notifications yet."],
    ['refuses the account', { settings: null, error: { kind: 'noAccess' }, saving: false }, 'Your pyobs account has no access to the portal of this site.'],
    ['is missing', undefined, 'This site has no portal that your pyobs account can use.'],
  ])('lists a site whose portal %s, and says so', async (_, state, text) => {
    states.value = state ? { [SITE]: state } : {}
    await show()
    expect(root.textContent).toContain(`Site ${SITE}`)
    expect(missing()).toBe(text)
    // Nothing to switch.
    expect(find(`notifications-site-${SITE}`)).toBeNull()
  })

  it('offers the errors of the modules at a site with an XMPP login that was never read', async () => {
    states.value = { [SITE]: { settings: { ...portal.settings, available: false }, error: null, saving: false } }
    logins.value = [`tim@${SITE}`]
    await show()
    expect(missing()).toContain("can't send")
    expect(modules()).not.toBeNull()
    expect(find(`notifications-site-${SITE}`)).not.toBeNull()
  })

  it('keeps the order of the sites when another one is connected, and marks that one', async () => {
    const cards = () => [...root.querySelectorAll('fieldset.site')].map((card) => card.getAttribute('data-testid'))
    const marked = () => [...root.querySelectorAll('[data-testid="notifications-connected"]')].map((mark) => mark.closest('fieldset')!.getAttribute('data-testid'))
    const order = ['notifications-a.example', 'notifications-b.example', 'notifications-c.example']
    states.value = {}
    sites.value = ['b.example', 'c.example', 'a.example']
    xmppStatus.value = 'connected'
    jid.value = 'tim@b.example/app'
    await show()
    expect(cards()).toEqual(order)
    expect(marked()).toEqual(['notifications-b.example'])

    xmppStatus.value = 'connecting'
    await nextTick()
    expect(marked()).toEqual([])

    // The list of sites has the connected one first.
    sites.value = ['c.example', 'b.example', 'a.example']
    xmppStatus.value = 'connected'
    jid.value = 'tim@c.example/app'
    await nextTick()
    expect(cards()).toEqual(order)
    expect(marked()).toEqual(['notifications-c.example'])
  })

  it('offers the login if the observations need one', async () => {
    status.value = 'signedOut'
    await show()
    expect(find('notifications-sign-in')).not.toBeNull()
    expect(find('notifications-none')).toBeNull()
  })
})

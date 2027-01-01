import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, ref, type App } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import './seedLoginServer'
import type { PortalRequest } from '../features/portal/adapter'
import { IMAGING, tree } from './scriptTreeFixture'

// On a phone the login comes back to the open page: every page that said "Your login has ended" has to go on by itself.

const SITE = 'monet.saao.ac.za'
const status = ref<'loading' | 'signedOut' | 'signedIn'>('signedOut')
vi.mock('@/composables/useKeycloak', () => ({
  useKeycloak: () => ({ status, username: ref('tim'), error: ref(''), login: vi.fn(), logout: vi.fn(), changeLoginServer: vi.fn(), hasLoggedInBefore: () => true }),
}))

const asked: string[] = []
const NOW = Date.now()
const obs = { id: 7, task: 'M31', state: 'completed', start: new Date(NOW - 7200_000).toISOString(), end: new Date(NOW - 3600_000).toISOString() }
const task = { id: 'M31', name: 'Andromeda', project: 'MON', priority: 5, duration: 300, active: true, constraints: [], merits: [], target: null, script: { class: IMAGING }, updated_at: '2026-12-11T10:00:00Z' }
const night = { id: 3, date: '2026-12-24', status: 'COMPLETED', started_at: null, finished_at: null, frames: { total: 5, done: 5, failed: 0 }, masters: 2, deviating: 0, rejected: 0 }
const list = (...results: object[]) => ({ count: results.length, next: null, results })
function answer(path: string): unknown {
  if (path === 'me/') return { username: 'tim', is_superuser: false, restricted: false }
  if (path === 'projects/') return { results: [{ code: 'MON', name: 'Monet', users: ['tim'], public: false }] }
  if (path === 'schema/scripts/') return tree
  if (path === 'schema/modules/') return { available: false, options: {} }
  if (path.startsWith('schema/') || path === 'site/') return {}
  if (path === 'tasks/') return list(task)
  if (path === 'tasks/M31/') return task
  if (path === 'observations/7/') return obs
  if (path === 'observations/') return list(obs)
  if (path === 'periods/') return { site: { enabled: true, next_run: null }, count: 1, results: [night] }
  if (path === 'periods/3/') return { ...night, calibs: [], rejected_frames: [], failed_frames: [], attempts: [] }
  return list()
}
const adapter = () => ({
  signedIn: () => status.value === 'signedIn',
  request: async (path: string, options?: PortalRequest) => {
    asked.push(`${options?.method ?? 'GET'} ${path}`)
    return status.value === 'signedIn' ? { status: 200, data: answer(path), available: true } : { status: 401, data: null, available: true }
  },
})
vi.mock('@/composables/usePortalAdapter', () => ({ portalAdapterOf: async () => adapter(), keycloakPortalAdapter: () => adapter() }))
vi.mock('@/features/hub/appOnly', () => ({ appFeatures: () => true }))

const { useSites } = await import('../composables/useSites')
const { useSiteList } = await import('../composables/useSiteList')
const { ISSUER } = await import('./seedLoginServer')

let app: App | null = null
let host: HTMLElement
beforeEach(() => {
  Element.prototype.scrollIntoView = () => {}
  status.value = 'signedOut'
  asked.length = 0
  const service = (type: string, more = {}) => ({ type, url: `https://${type}.${SITE}/`, api: `https://${type}.${SITE}/api/`, ...more })
  useSites().sites.value = {
    [SITE]: { version: 1, name: 'MONET South', keycloak: { issuer: ISSUER, client_id: 'pyobs-app' }, services: [service('portal'), service('archive', { site: 'monets' }), service('pipeline', { site: 'monets' })] },
  }
  useSiteList().addSite(SITE)
  // The site file is there already.
  vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))))
})
afterEach(() => {
  app?.unmount()
  app = null
  host.remove()
  vi.unstubAllGlobals()
})
const later = (ms = 40) => new Promise((r) => setTimeout(r, ms))

async function open(view: () => Promise<{ default: object }>, pattern: string, path: string) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: pattern, component: (await view()).default }, { path: '/:rest(.*)*', component: { template: '<i />' } }] })
  await router.push(path)
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ template: '<RouterView />' })
  app.use(router)
  app.mount(host)
  await later()
  return router
}
const ended = () => /login has ended/i.test(host.textContent ?? '')

const pages: [string, () => Promise<{ default: object }>, string, string, string][] = [
  ['last observations', () => import('../views/LastObservationsView.vue'), '/portal/:domain/observations', `/portal/${SITE}/observations`, 'Andromeda'],
  ['frames', () => import('../views/ObservationFramesView.vue'), '/portal/:domain/observations/:id/frames', `/portal/${SITE}/observations/7/frames`, 'Andromeda'],
  ['tasks', () => import('../views/PortalTasksView.vue'), '/portal/:domain', `/portal/${SITE}`, 'Andromeda'],
  ['a task', () => import('../views/PortalTaskView.vue'), '/portal/:domain/tasks/:task', `/portal/${SITE}/tasks/M31`, 'Andromeda'],
  ['a new task', () => import('../views/PortalNewTaskView.vue'), '/portal/:domain/tasks/new', `/portal/${SITE}/tasks/new`, 'Code'],
  ['reduction', () => import('../views/ReductionView.vue'), '/reduction/:domain', `/reduction/${SITE}`, '24'],
  ['a reduced night', () => import('../views/ReductionNightView.vue'), '/reduction/:domain/:id', `/reduction/${SITE}/3`, '5'],
  ['the overview', () => import('../views/SiteOverviewView.vue'), '/site/:domain', `/site/${SITE}`, 'Last: Andromeda'],
]

describe('after signing in on the page', () => {
  it.each(pages)('%s: is read again by itself, once', async (_name, view, pattern, path, content) => {
    await open(view, pattern, path)
    expect(ended()).toBe(true)
    asked.length = 0
    status.value = 'signedIn'
    await later(80)
    expect(ended()).toBe(false)
    expect(host.textContent).toContain(content)
    // Raw and reduced frames have the same address, the overview asks for the observations twice.
    const main = asked.filter((a) => !/me\/|schema|site\/|frames|observations\/$/.test(a))
    expect(new Set(main).size).toBe(main.length)
  })

  it('a task whose login ends while saving keeps what was typed, and asks before it is left', async () => {
    status.value = 'signedIn'
    const router = await open(() => import('../views/PortalTaskView.vue'), '/portal/:domain/tasks/:task', `/portal/${SITE}/tasks/M31`)
    const name = () => host.querySelector('#t-name') as HTMLInputElement
    name().value = 'Changed'
    name().dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    status.value = 'signedOut'
    ;(host.querySelector('[data-testid="portal-save"]') as HTMLElement).click()
    await nextTick()
    ;(document.querySelector('[data-testid="portal-confirm-yes"]') as HTMLElement).click()
    await later()
    expect(asked).toContain('PATCH tasks/M31/')
    expect(ended()).toBe(true)
    expect(name().value).toBe('Changed')
    void router.push('/elsewhere')
    await later()
    expect(router.currentRoute.value.path).toBe(`/portal/${SITE}/tasks/M31`)
    asked.length = 0
    status.value = 'signedIn'
    await later()
    expect(ended()).toBe(false)
    expect(name().value).toBe('Changed')
    expect(asked).not.toContain('GET tasks/M31/')
  })
})

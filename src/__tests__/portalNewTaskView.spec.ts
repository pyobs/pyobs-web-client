import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { PortalAdapter, PortalRequest } from '../features/portal/adapter'
import { IMAGING, tree } from './scriptTreeFixture'

const P = 'pyobs.robotic.scheduler.targets.'
const calls: { path: string; options?: PortalRequest }[] = []
let answers: Record<string, (options?: PortalRequest) => { status: number; data: unknown }> = {}

vi.mock('@/composables/usePortalAdapter', () => ({
  portalAdapterOf: async (): Promise<PortalAdapter> => ({
    signedIn: () => true,
    request: async (path, options) => {
      calls.push({ path, options })
      const answer = answers[`${options?.method ?? 'GET'} ${path}`]
      const { status, data } = answer ? answer(options) : { status: 404, data: null }
      return { status, data, available: true }
    },
  }),
}))

const taskOut = { id: 'T1', name: 'First', project: 'MON', priority: 1, duration: 300, active: false, constraints: [], merits: [], target: null, script: { class: IMAGING }, updated_at: '2026-12-11T10:00:00Z' }

function portal(extra: typeof answers = {}, me = { username: 'tim', is_superuser: false, restricted: false }) {
  answers = {
    'GET me/': () => ({ status: 200, data: me }),
    'GET projects/': () => ({ status: 200, data: { results: [{ code: 'MON', name: 'Monet', users: ['tim'], public: false }, { code: 'PUB', name: 'Public', users: [], public: true }] } }),
    'GET schema/targets/': () => ({ status: 200, data: { SiderealTarget: { type: 'object', properties: { name: { type: 'string' }, ra: { type: 'number' }, dec: { type: 'number' } } } } }),
    'GET schema/pickers/': () => ({ status: 200, data: {} }),
    'GET schema/constraints/': () => ({ status: 200, data: {} }),
    'GET schema/merits/': () => ({ status: 200, data: {} }),
    'GET schema/scripts/': () => ({ status: 200, data: tree }),
    'GET schema/modules/': () => ({ status: 200, data: { available: false, options: {} } }),
    'GET site/': () => ({ status: 200, data: {} }),
    'POST validate_script/': () => ({ status: 200, data: { valid: true } }),
    'POST estimate_duration/': () => ({ status: 200, data: { duration: 600 } }),
    ...extra,
  }
}

let app: App | null = null
let host: HTMLElement | null = null
afterEach(() => {
  app?.unmount()
  host?.remove()
  app = null
  calls.length = 0
})
const later = (ms = 30) => new Promise((r) => setTimeout(r, ms))

async function mount() {
  const { default: View } = await import('../views/PortalNewTaskView.vue')
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/portal/:domain/tasks/new', component: View },
      { path: '/portal/:domain/tasks/:task', component: { template: '<i />' } },
      { path: '/portal/:domain', component: { template: '<i />' } },
    ],
  })
  await router.push('/portal/site.example/tasks/new')
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp(View)
  app.use(router)
  app.mount(host)
  await later()
  const q = (selector: string) => host!.querySelector(selector) as HTMLElement
  return { q, router, el: host }
}
async function type(input: HTMLInputElement, text: string) {
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}
async function choose(select: HTMLElement, value: string) {
  ;(select as HTMLSelectElement).value = value
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await nextTick()
}
const click = async (el: Element | null) => {
  ;(el as HTMLElement).click()
  await nextTick()
}

async function fill(q: (s: string) => HTMLElement) {
  await type(q('#n-id') as HTMLInputElement, 'T1')
  await type(q('#n-name') as HTMLInputElement, 'First')
  await click(q('[data-testid="new-script-pick"]'))
  await later(500)
}

describe('the new task page', () => {
  it('offers only the projects the user is a member of, and takes the only one itself', async () => {
    portal()
    const { q } = await mount()
    const options = [...(q('[data-testid="new-project"]') as HTMLSelectElement).options].map((o) => o.value)
    expect(options).toEqual(['', 'MON'])
    expect((q('[data-testid="new-project"]') as HTMLSelectElement).value).toBe('MON')
  })

  it('cannot create before the script is picked, says why, and then sends everything in one post', async () => {
    portal({ 'POST projects/MON/tasks/': () => ({ status: 201, data: taskOut }) })
    const { q, router } = await mount()
    expect((q('[data-testid="new-create"]') as HTMLButtonElement).disabled).toBe(true)
    expect(q('[data-testid="new-missing"]').textContent).toContain('Pick a script')
    await fill(q)
    // The estimate filled the duration (600 s).
    expect((q('#n-minutes') as HTMLInputElement).value).toBe('10')
    expect((q('[data-testid="new-create"]') as HTMLButtonElement).disabled).toBe(false)
    await click(q('[data-testid="new-create"]'))
    await later()
    const post = calls.find((c) => c.options?.method === 'POST' && c.path === 'projects/MON/tasks/')!
    expect(post.options?.body).toMatchObject({ id: 'T1', name: 'First', project: 'MON', priority: 1, duration: 600, active: false, constraints: [], merits: [], target: null })
    expect((post.options?.body as { script: { class: string } }).script.class).toBe(IMAGING)
    expect(router.currentRoute.value.fullPath).toBe('/portal/site.example/tasks/T1?created=1')
  })

  it('shows what the portal refused under the field and stays on the page', async () => {
    portal({ 'POST projects/MON/tasks/': () => ({ status: 400, data: { code: ['task with this code already exists.'] } }) })
    const { q, router, el } = await mount()
    await fill(q)
    await click(q('[data-testid="new-create"]'))
    await later()
    expect(el.textContent).toContain('already exists')
    expect(router.currentRoute.value.path).toBe('/portal/site.example/tasks/new')
  })

  it('asks the portal whether the task exists after an answer that is not clear', async () => {
    portal({
      'POST projects/MON/tasks/': () => ({ status: 0, data: null }),
      'GET tasks/T1/': () => ({ status: 200, data: taskOut }),
    })
    const { q, router } = await mount()
    await fill(q)
    await click(q('[data-testid="new-create"]'))
    await later()
    expect(router.currentRoute.value.fullPath).toBe('/portal/site.example/tasks/T1?created=1')
  })

  it('offers the visibility once the target has coordinates', async () => {
    portal()
    const { q, el } = await mount()
    expect(q('[data-testid="new-visibility"]')).toBeNull()
    await choose(q('[data-testid="target-class"]'), 'SiderealTarget')
    await type(el.querySelector('[data-testid="target-name"]') as HTMLInputElement, 'M31')
    await type(el.querySelector('[data-testid="target-ra"]') as HTMLInputElement, '10')
    await type(el.querySelector('[data-testid="target-dec"]') as HTMLInputElement, '41')
    expect(q('[data-testid="new-visibility"]')).not.toBeNull()
  })

  it('needs a target for a restricted account', async () => {
    portal({ 'GET site/': () => ({ status: 200, data: { restrictions: { max_priority: 5, max_merit: 10, global_constraints: [] } } }) }, { username: 'tim', is_superuser: false, restricted: true })
    const { q, el } = await mount()
    await fill(q)
    expect(q('[data-testid="new-restrictions"]').textContent).toContain('limited to 5')
    expect(q('[data-testid="new-missing"]').textContent).toContain('target')
    await choose(q('[data-testid="target-class"]'), 'SiderealTarget')
    await type(el.querySelector('[data-testid="target-name"]') as HTMLInputElement, 'M31')
    await type(el.querySelector('[data-testid="target-ra"]') as HTMLInputElement, '10')
    await type(el.querySelector('[data-testid="target-dec"]') as HTMLInputElement, '41')
    expect(q('[data-testid="new-missing"]')).toBeNull()
  })
})

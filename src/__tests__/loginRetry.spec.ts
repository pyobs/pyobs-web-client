import { beforeEach, expect, it, vi } from 'vitest'
import { createApp } from 'vue'

// A saved login that is wrong: App.vue sets the login screen up again after every attempt.
const { status, connect } = await vi.hoisted(async () => ({
  status: (await import('vue')).ref('disconnected'),
  connect: vi.fn(() => Promise.reject(new Error('Auth failed'))),
}))
vi.mock('../composables/useXmpp', () => ({ useXmpp: () => ({ status, errorMessage: 'Authentication failed.', jid: { value: '' }, modules: { value: [] }, connect }) }))
vi.mock('../composables/useCredentialStore', () => ({ useCredentialStore: () => ({ getPassword: () => Promise.resolve('old'), setPassword: vi.fn() }) }))
vi.mock('../composables/useSites', () => ({ useSites: () => ({ ensureSite: () => Promise.resolve(), refreshSite: () => Promise.resolve() }) }))
vi.mock('vue-router', () => ({ useRouter: () => ({ replace: vi.fn() }), useRoute: () => ({ query: { connect: 'tim@site.example' } }) }))
import LoginView from '../views/LoginView.vue'

async function open(): Promise<HTMLElement> {
  const el = document.createElement('div')
  const app = createApp(LoginView)
  app.component('RouterLink', { template: '<a />' })
  app.mount(el)
  await new Promise((resolve) => setTimeout(resolve, 20))
  return el
}

beforeEach(() => {
  connect.mockClear()
  vi.stubGlobal('__APP_VERSION__', 'test')
})

it('connects at once with the saved password, but asks for it after a failed attempt', async () => {
  status.value = 'disconnected'
  await open()
  expect(connect).toHaveBeenCalledTimes(1)

  status.value = 'error'
  const again = await open()
  expect(connect).toHaveBeenCalledTimes(1)
  expect(again.textContent).toContain('Authentication failed.')
  expect(again.querySelector('input[type=password]')).not.toBeNull()
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive, ref } from 'vue'

const route = reactive({ params: {} as Record<string, string>, meta: {} as Record<string, string> })
const status = ref('disconnected')
const jid = ref('')
const logins = ref<object[]>([])
vi.mock('vue-router', () => ({ useRoute: () => route }))
vi.mock('@/composables/useXmpp', () => ({ useXmpp: () => ({ status, jid }) }))
vi.mock('@/composables/useSites', () => ({ useSites: () => ({ getSite: (d: string) => ({ site: d === 'north.example' ? { name: 'North' } : undefined }) }) }))
vi.mock('@/composables/useSiteList', () => ({
  domainOf: (j: string) => (j.split('/')[0]!.split('@')[1] ?? '').toLowerCase(),
  useSiteList: () => ({ logins, findSite: (d: string) => (d === 'south.example' ? { label: 'My South' } : undefined) }),
}))
const { useConnectionInfo } = await import('@/composables/useConnectionInfo')

describe('useConnectionInfo', () => {
  beforeEach(() => {
    route.params = {}
    route.meta = {}
    status.value = 'connected'
    jid.value = 'tim@north.example/web'
    logins.value = [{}]
  })

  it('names the site by its label, the site file or the domain', () => {
    const info = useConnectionInfo()
    expect(info.name.value).toBe('North')
    jid.value = 'tim@south.example'
    expect(info.name.value).toBe('My South')
    jid.value = 'tim@other.example'
    expect(info.name.value).toBe('other.example')
  })

  it('is elsewhere only on the page of another site, and only while connected', () => {
    const { elsewhere } = useConnectionInfo()
    expect(elsewhere.value).toBe(false)
    route.params = { domain: 'North.example' }
    expect(elsewhere.value).toBe(false)
    route.params = { domain: 'south.example' }
    expect(elsewhere.value).toBe(true)
    status.value = 'connecting'
    expect(elsewhere.value).toBe(false)
  })

  it('is of no use to someone without an XMPP login', () => {
    const { relevant } = useConnectionInfo()
    status.value = 'disconnected'
    expect(relevant.value).toBe(true)
    logins.value = []
    expect(relevant.value).toBe(false)
    // Except where the modules are: there is the way to add one.
    for (const [key, tab] of [['siteSection', 'xmpp'], ['siteTab', 'events'], ['siteTab', 'shell']] as const) {
      route.meta = { [key]: tab }
      expect(relevant.value).toBe(true)
    }
  })
})

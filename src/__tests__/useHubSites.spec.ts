import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import { ISSUER } from './seedLoginServer'

const sites = ref<{ domain: string; hub?: boolean }[]>([])
const active = ref<{ domain: string; hub?: boolean } | undefined>(undefined)
const files: Record<string, unknown> = {}

vi.mock('@/composables/useSiteList', () => ({ useSiteList: () => ({ sites, activeSite: active }) }))
vi.mock('@/composables/useKeycloak', () => ({
  useKeycloak: () => ({ status: ref('signedIn'), hasLoggedInBefore: () => true }),
}))
vi.mock('@/composables/useSites', () => ({
  useSites: () => ({
    getSite: (d: string) => ({ site: files[d] }),
    ensureSite: async () => {},
  }),
}))

const { useHubSites } = await import('../features/hub/useHubSites')

const IAG = 'iag50srv.astro.physik.uni-goettingen.de'
const keycloak = { issuer: ISSUER }
const adminSite = (domain: string) => ({
  keycloak,
  services: [{ type: 'admin', url: `https://admin.${domain}/`, api: `https://admin.${domain}/api/` }],
})

describe('useHubSites', () => {
  beforeEach(() => {
    sites.value = []
    active.value = undefined
    for (const k of Object.keys(files)) delete files[k]
  })

  it('lists a domain once, however often it is saved', () => {
    files[IAG] = adminSite(IAG)
    sites.value = [{ domain: IAG }, { domain: IAG }]
    expect(useHubSites().sites.value).toEqual([IAG])
  })

  it('leaves out a site without admin or portal, and one that may not get a token', () => {
    files['monet.saao.ac.za'] = { keycloak, services: [{ type: 'weather', url: 'https://monet.saao.ac.za/w/' }] }
    files['example.org'] = adminSite('example.org')
    files[IAG] = adminSite(IAG)
    sites.value = [{ domain: 'monet.saao.ac.za' }, { domain: 'example.org' }, { domain: IAG }, { domain: 'unknown.org' }]
    expect(useHubSites().sites.value).toEqual([IAG])
  })

  it('leaves out a site that uses another login server, or none', () => {
    files[IAG] = { ...adminSite(IAG), keycloak: { issuer: 'https://auth.example.org/realms/pyobs' } }
    files['monet.saao.ac.za'] = { ...adminSite('monet.saao.ac.za'), keycloak: undefined }
    sites.value = [{ domain: IAG }, { domain: 'monet.saao.ac.za' }]
    expect(useHubSites().sites.value).toEqual([])
  })

  it('puts the active site first, then the list order', () => {
    files[IAG] = adminSite(IAG)
    files['monet.saao.ac.za'] = adminSite('monet.saao.ac.za')
    sites.value = [{ domain: IAG }, { domain: 'monet.saao.ac.za' }]
    active.value = { domain: 'monet.saao.ac.za' }
    expect(useHubSites().sites.value).toEqual(['monet.saao.ac.za', IAG])
  })

  it('takes a site with only a portal', () => {
    files[IAG] = { keycloak, services: [{ type: 'portal', url: `https://observe.${IAG}/`, api: `https://observe.${IAG}/api/` }] }
    sites.value = [{ domain: IAG }]
    expect(useHubSites().sites.value).toEqual([IAG])
  })

  it('leaves out a site with hub: false, also when it is the active one', () => {
    files[IAG] = adminSite(IAG)
    files['monet.saao.ac.za'] = adminSite('monet.saao.ac.za')
    sites.value = [{ domain: IAG, hub: false }, { domain: 'monet.saao.ac.za' }]
    active.value = { domain: IAG, hub: false }
    expect(useHubSites().sites.value).toEqual(['monet.saao.ac.za'])
  })
})

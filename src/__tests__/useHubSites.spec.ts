import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'

const profiles = ref<{ domain: string }[]>([])
const active = ref<{ domain: string } | undefined>(undefined)
const files: Record<string, unknown> = {}

vi.mock('@/composables/useProfiles', () => ({ useProfiles: () => ({ profiles, activeProfile: active }) }))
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
const adminSite = (domain: string) => ({
  services: [{ type: 'admin', url: `https://admin.${domain}/`, api: `https://admin.${domain}/api/` }],
})

describe('useHubSites', () => {
  beforeEach(() => {
    profiles.value = []
    active.value = undefined
    for (const k of Object.keys(files)) delete files[k]
  })

  it('lists a domain once, however many profiles it has', () => {
    files[IAG] = adminSite(IAG)
    profiles.value = [{ domain: IAG }, { domain: IAG.toUpperCase() }]
    expect(useHubSites().sites.value).toEqual([IAG])
  })

  it('leaves out a site without admin or portal, and one that may not get a token', () => {
    files['monet.saao.ac.za'] = { services: [{ type: 'weather', url: 'https://monet.saao.ac.za/w/' }] }
    files['example.org'] = adminSite('example.org')
    files[IAG] = adminSite(IAG)
    profiles.value = [{ domain: 'monet.saao.ac.za' }, { domain: 'example.org' }, { domain: IAG }, { domain: 'unknown.org' }]
    expect(useHubSites().sites.value).toEqual([IAG])
  })

  it('puts the active profile first, then the list order', () => {
    files[IAG] = adminSite(IAG)
    files['monet.saao.ac.za'] = adminSite('monet.saao.ac.za')
    profiles.value = [{ domain: IAG }, { domain: 'monet.saao.ac.za' }]
    active.value = { domain: 'monet.saao.ac.za' }
    expect(useHubSites().sites.value).toEqual(['monet.saao.ac.za', IAG])
  })

  it('takes a site with only a portal', () => {
    files[IAG] = { services: [{ type: 'portal', url: `https://observe.${IAG}/`, api: `https://observe.${IAG}/api/` }] }
    profiles.value = [{ domain: IAG }]
    expect(useHubSites().sites.value).toEqual([IAG])
  })
})

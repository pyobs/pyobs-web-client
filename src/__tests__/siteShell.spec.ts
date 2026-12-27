import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const keycloak = { status: ref('signedIn'), hasLoggedInBefore: () => before }
let before = false
let hub: string[] = []
const jid = ref('')
vi.mock('@/composables/useKeycloak', () => ({ useKeycloak: () => keycloak }))
vi.mock('@/composables/useXmpp', () => ({ useXmpp: () => ({ jid, status: ref('connected') }) }))
vi.mock('@/features/hub/useHubSites', () => ({ hubSites: () => hub }))

const { inSiteShell, shellSite } = await import('../features/hub/siteNav')

describe('modules as pages of the site', () => {
  beforeEach(() => {
    hub = ['a.example']
    before = false
    keycloak.status.value = 'signedIn'
  })
  it('for a site on the hub, for someone who is or was signed in', () => {
    expect(inSiteShell('a.example')).toBe(true)
    keycloak.status.value = 'signedOut'
    expect(inSiteShell('a.example')).toBe(false)
    before = true
    expect(inSiteShell('a.example')).toBe(true)
  })
  it('not for other sites, and nowhere in the web version, whose hub is empty', () => {
    expect(inSiteShell('b.example')).toBe(false)
    hub = []
    expect(inSiteShell('a.example')).toBe(false)
  })
  it('takes the site from the connection', () => {
    expect(shellSite()).toBe('')
    jid.value = 'tim@A.example/web'
    expect(shellSite()).toBe('a.example')
    jid.value = 'tim@b.example'
    expect(shellSite()).toBe('')
  })
})

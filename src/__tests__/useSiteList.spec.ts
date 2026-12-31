import { describe, it, expect, beforeEach, vi } from 'vitest'

const SITES = 'pyobs_site_list'
const LOGINS = 'pyobs_xmpp_logins'
const ACTIVE = 'pyobs_active_site'
const OLD_PROFILES = 'pyobs_profiles'
const OLD_LOGINS = 'pyobs_recent_logins'
const OLD_ACTIVE = 'pyobs_active_profile'

// The store is read once at module load, so migration needs a fresh copy of the module.
async function fresh() {
  vi.resetModules()
  const { useSiteList } = await import('../composables/useSiteList')
  return useSiteList()
}

const stored = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null')

// 0.19.0's own readers of the old keys (src/composables/useProfiles.ts at v0.19.0), copied here so
// the downgrade writer is checked against what an old install really accepts.
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function parseProfile19(value: unknown) {
  if (!isObject(value) || typeof value.id !== 'string' || typeof value.domain !== 'string') return null
  const xmpp = isObject(value.xmpp) && typeof value.xmpp.jid === 'string' ? { jid: value.xmpp.jid } : undefined
  return {
    id: value.id,
    ...(typeof value.label === 'string' && value.label ? { label: value.label } : {}),
    domain: value.domain,
    ...(xmpp ? { xmpp } : {}),
    services: isObject(value.services) ? value.services : {},
  }
}

beforeEach(() => localStorage.clear())

describe('migration from 0.19.0 profiles', () => {
  it('starts empty without any stored data', async () => {
    const { sites, logins } = await fresh()
    expect(sites.value).toEqual([])
    expect(logins.value).toEqual([])
  })

  it('turns profiles into sites and logins', async () => {
    localStorage.setItem(
      OLD_PROFILES,
      JSON.stringify([
        { id: 'p1', label: 'IAG50 (operator)', domain: 'iag50srv.example', xmpp: { jid: 'tim@iag50srv.example/pyobs' }, services: {} },
        { id: 'p2', domain: 'monet.example', services: {} },
      ]),
    )
    localStorage.setItem(OLD_ACTIVE, 'p1')
    const { sites, logins, activeSite } = await fresh()
    expect(sites.value).toEqual([{ domain: 'iag50srv.example', label: 'IAG50 (operator)' }, { domain: 'monet.example' }])
    expect(logins.value).toEqual([{ jid: 'tim@iag50srv.example/pyobs', label: 'IAG50 (operator)' }])
    expect(activeSite.value?.domain).toBe('iag50srv.example')
  })

  it('copies a label to the site only when the domain has exactly one profile', async () => {
    localStorage.setItem(
      OLD_PROFILES,
      JSON.stringify([
        { id: 'a', label: 'Mine', domain: 'a.example', xmpp: { jid: 'tim@a.example' }, services: {} },
        { id: 'b', label: 'Operator', domain: 'a.example', xmpp: { jid: 'op@a.example' }, services: {} },
      ]),
    )
    const { sites, logins } = await fresh()
    expect(sites.value).toEqual([{ domain: 'a.example' }])
    expect(logins.value.map((l) => [l.jid, l.label])).toEqual([
      ['tim@a.example', 'Mine'],
      ['op@a.example', 'Operator'],
    ])
  })

  it('keeps all logins of one domain, none is merged or dropped', async () => {
    localStorage.setItem(
      OLD_PROFILES,
      JSON.stringify([
        { id: 'a', domain: 'a.example', xmpp: { jid: 'tim@a.example' }, services: {} },
        { id: 'b', domain: 'a.example', xmpp: { jid: 'op@a.example' }, services: {} },
        { id: 'c', domain: 'a.example', xmpp: { jid: 'tim@a.example' }, services: {} },
      ]),
    )
    const { logins, loginsOf } = await fresh()
    expect(logins.value.map((l) => l.jid)).toEqual(['tim@a.example', 'op@a.example'])
    expect(loginsOf('A.example')).toHaveLength(2)
  })

  it('lowercases the domain', async () => {
    localStorage.setItem(OLD_PROFILES, JSON.stringify([{ id: 'a', domain: 'A.Example', services: {} }]))
    expect((await fresh()).sites.value).toEqual([{ domain: 'a.example' }])
  })

  it('runs only once and does not delete the old keys', async () => {
    localStorage.setItem(OLD_PROFILES, JSON.stringify([{ id: 'a', domain: 'a.example', xmpp: { jid: 'u@a.example' }, services: {} }]))
    const first = (await fresh()).sites.value
    const second = (await fresh()).sites.value
    expect(second).toEqual(first)
    expect(localStorage.getItem(OLD_PROFILES)).not.toBeNull()
  })
})

describe('migration from the oldest login list', () => {
  it('keeps order and labels, including the plain-string format', async () => {
    localStorage.setItem(OLD_LOGINS, JSON.stringify([{ jid: 'u@a', label: 'A' }, 'u@b', { nonsense: true }]))
    const { sites, logins } = await fresh()
    expect(logins.value).toEqual([{ jid: 'u@a', label: 'A' }, { jid: 'u@b' }])
    expect(sites.value).toEqual([{ domain: 'a', label: 'A' }, { domain: 'b' }])
  })

  it('survives broken JSON in any stored list', async () => {
    localStorage.setItem(OLD_LOGINS, '{not json')
    expect((await fresh()).logins.value).toEqual([])

    localStorage.setItem(OLD_LOGINS, JSON.stringify([{ jid: 'u@a' }]))
    localStorage.setItem(OLD_PROFILES, '{not json')
    expect((await fresh()).logins.value.map((l) => l.jid)).toEqual(['u@a'])

    localStorage.setItem(SITES, '{not json')
    localStorage.setItem(LOGINS, '[{"jid":"x@y"}]')
    const { sites, logins } = await fresh()
    expect(logins.value.map((l) => l.jid)).toEqual(['x@y'])
    expect(sites.value.map((s) => s.domain)).toEqual(['y'])
  })

  it('does not bring back a removed login', async () => {
    localStorage.setItem(OLD_LOGINS, JSON.stringify([{ jid: 'u@a' }]))
    ;(await fresh()).removeLogin('u@a')
    expect((await fresh()).logins.value).toEqual([])
  })
})

describe('sites and logins', () => {
  it('adding a login adds its site, a site needs no login', async () => {
    const { addSite, addLogin, sites, logins } = await fresh()
    addSite('Monet.Example', 'MONET')
    addLogin('u@a.example', 'Me')
    expect(sites.value.map((s) => s.domain)).toEqual(['monet.example', 'a.example'])
    expect(logins.value).toEqual([{ jid: 'u@a.example', label: 'Me' }])
    expect(sites.value.find((s) => s.domain === 'a.example')?.label).toBeUndefined()
  })

  it('moves a re-added entry to the front and keeps its label', async () => {
    const { addLogin, addSite, logins, sites } = await fresh()
    addLogin('u@a', 'A')
    addLogin('u@b')
    addLogin('u@a')
    expect(logins.value).toEqual([{ jid: 'u@a', label: 'A' }, { jid: 'u@b' }])
    addSite('a')
    expect(sites.value[0]!.domain).toBe('a')
  })

  it('activating a login makes its site active and first', async () => {
    const { addLogin, activateLogin, activeSite, sites } = await fresh()
    addLogin('u@a')
    addLogin('u@b')
    activateLogin('u@a')
    expect(activeSite.value?.domain).toBe('a')
    expect(sites.value[0]!.domain).toBe('a')
    expect(localStorage.getItem(ACTIVE)).toBe('a')
  })

  it('removing the last login keeps the site, removing the site removes its logins', async () => {
    const { addLogin, removeLogin, removeSite, sites, logins, activateLogin, activeSite } = await fresh()
    addLogin('u@a')
    addLogin('o@a')
    activateLogin('u@a')
    removeLogin('u@a')
    removeLogin('o@a')
    expect(sites.value.map((s) => s.domain)).toEqual(['a'])
    addLogin('u@a')
    removeSite('a')
    expect(sites.value).toEqual([])
    expect(logins.value).toEqual([])
    expect(activeSite.value).toBeUndefined()
  })

  it('sets and clears labels', async () => {
    const { addLogin, setLoginLabel, setSiteLabel, logins, sites } = await fresh()
    addLogin('u@a', 'A')
    setLoginLabel('u@a', undefined)
    setSiteLabel('a', 'Site A')
    expect(logins.value).toEqual([{ jid: 'u@a' }])
    expect(sites.value).toEqual([{ domain: 'a', label: 'Site A' }])
    setSiteLabel('a', undefined)
    expect(sites.value).toEqual([{ domain: 'a' }])
  })

  it('repairs a login without a site on load', async () => {
    localStorage.setItem(SITES, JSON.stringify([{ domain: 'a' }]))
    localStorage.setItem(LOGINS, JSON.stringify([{ jid: 'u@b' }]))
    expect((await fresh()).sites.value.map((s) => s.domain)).toEqual(['a', 'b'])
  })

  it('keeps the new lists across a reload', async () => {
    const first = await fresh()
    first.addLogin('u@a', 'A')
    first.addSite('b')
    const again = await fresh()
    expect(again.sites.value.map((s) => s.domain)).toEqual(['b', 'a'])
    expect(again.logins.value).toEqual([{ jid: 'u@a', label: 'A' }])
  })
})

describe('keys for a downgrade to 0.19.0', () => {
  it('writes profiles that 0.19.0 accepts, one per login and one per site without a login', async () => {
    const { addLogin, addSite, setSiteLabel, activateLogin } = await fresh()
    addLogin('u@a.example', 'A')
    addSite('monet.example')
    setSiteLabel('monet.example', 'MONET')
    activateLogin('u@a.example')
    const profiles = (stored(OLD_PROFILES) as unknown[]).map(parseProfile19)
    expect(profiles.every((p) => p !== null)).toBe(true)
    expect(profiles).toEqual([
      { id: 'login:u@a.example', label: 'A', domain: 'a.example', xmpp: { jid: 'u@a.example' }, services: {} },
      { id: 'site:monet.example', label: 'MONET', domain: 'monet.example', services: {} },
    ])
    expect(stored(OLD_LOGINS)).toEqual([{ jid: 'u@a.example', label: 'A' }])
    expect(localStorage.getItem(OLD_ACTIVE)).toBe('login:u@a.example')
  })

  it('clears the old active profile when the active site is removed', async () => {
    const { addLogin, activateLogin, removeSite } = await fresh()
    addLogin('u@a')
    activateLogin('u@a')
    removeSite('a')
    expect(localStorage.getItem(OLD_ACTIVE)).toBeNull()
    expect(stored(OLD_PROFILES)).toEqual([])
  })

  it('holds no secrets in any key', async () => {
    const { addLogin } = await fresh()
    addLogin('u@a', 'A')
    for (const key of [SITES, LOGINS, ACTIVE, OLD_PROFILES, OLD_LOGINS]) {
      expect(localStorage.getItem(key) ?? '').not.toMatch(/password|token|secret/i)
    }
  })
})

describe('what was typed as a login', () => {
  it('gets the domain of the site, unless it has one or no site is known', async () => {
    const { fullJid } = await import('../composables/useSiteList')
    expect(fullJid(' tim ', 'site.example')).toBe('tim@site.example')
    expect(fullJid('tim@other.example', 'site.example')).toBe('tim@other.example')
    expect(fullJid('site.example', '')).toBe('site.example')
    expect(fullJid('  ', 'site.example')).toBe('')
  })
})

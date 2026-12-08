import { describe, it, expect, beforeEach, vi } from 'vitest'

const PROFILES = 'pyobs_profiles'
const LEGACY = 'pyobs_recent_logins'

// The store is read once at module load, so migration needs a fresh copy of the module.
async function freshProfiles() {
  vi.resetModules()
  const { useProfiles } = await import('../composables/useProfiles')
  return useProfiles()
}

const stored = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null')

beforeEach(() => localStorage.clear())

describe('migration from the recent logins', () => {
  it('starts empty without any stored data', async () => {
    const { profiles } = await freshProfiles()
    expect(profiles.value).toEqual([])
  })

  it('turns one login into one XMPP-only profile', async () => {
    localStorage.setItem(LEGACY, JSON.stringify([{ jid: 'tim@a.example/pyobs', label: 'A' }]))
    const { profiles } = await freshProfiles()
    expect(profiles.value).toEqual([
      { id: expect.any(String), label: 'A', domain: 'a.example', xmpp: { jid: 'tim@a.example/pyobs' }, services: {} },
    ])
  })

  it('keeps order and labels of several logins, including the plain-string format', async () => {
    localStorage.setItem(LEGACY, JSON.stringify([{ jid: 'u@a', label: 'A' }, 'u@b', { nonsense: true }]))
    const { xmppProfiles } = await freshProfiles()
    expect(xmppProfiles.value.map((p) => [p.xmpp.jid, p.label])).toEqual([
      ['u@a', 'A'],
      ['u@b', undefined],
    ])
    expect(new Set(xmppProfiles.value.map((p) => p.id)).size).toBe(2)
  })

  it('runs only once', async () => {
    localStorage.setItem(LEGACY, JSON.stringify([{ jid: 'u@a' }]))
    const first = (await freshProfiles()).profiles.value
    const second = (await freshProfiles()).profiles.value
    expect(second).toEqual(first)
  })

  it('does not bring back a removed profile', async () => {
    localStorage.setItem(LEGACY, JSON.stringify([{ jid: 'u@a' }]))
    ;(await freshProfiles()).removeProfile('u@a')
    expect((await freshProfiles()).profiles.value).toEqual([])
  })

  it('survives broken JSON in either store', async () => {
    localStorage.setItem(LEGACY, '{not json')
    expect((await freshProfiles()).profiles.value).toEqual([])

    localStorage.setItem(LEGACY, JSON.stringify([{ jid: 'u@a' }]))
    localStorage.setItem(PROFILES, '{not json')
    expect((await freshProfiles()).xmppProfiles.value.map((p) => p.xmpp.jid)).toEqual(['u@a'])
  })
})

describe('profile changes', () => {
  it('keeps the old list up to date, for a downgrade', async () => {
    const { saveXmppProfile, setProfileLabel, removeProfile } = await freshProfiles()
    saveXmppProfile('u@a', 'A')
    saveXmppProfile('u@b')
    expect(stored(LEGACY)).toEqual([{ jid: 'u@b' }, { jid: 'u@a', label: 'A' }])
    setProfileLabel('u@a', undefined)
    removeProfile('u@b')
    expect(stored(LEGACY)).toEqual([{ jid: 'u@a' }])
  })

  it('keeps id and label when a profile is used again, and makes it active', async () => {
    const { profiles, activeProfile, saveXmppProfile, activateXmppProfile } = await freshProfiles()
    const a = saveXmppProfile('u@a', 'A')
    saveXmppProfile('u@b')
    activateXmppProfile('u@a')
    expect(profiles.value.map((p) => p.id)[0]).toBe(a.id)
    expect(activeProfile.value).toMatchObject({ id: a.id, label: 'A' })
    expect((await freshProfiles()).activeProfile.value?.id).toBe(a.id)
  })
})

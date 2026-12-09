import { describe, it, expect, beforeEach } from 'vitest'
import { clearHubCache, loadHubCache, saveSiteCache } from '../features/hub/hubCache'

const counts = { total: 5, running: 3, problems: 1, stopped: 1 }
const site = { hosts: [{ name: 'a', label: 'A', counts, at: 1000 }] }

describe('hubCache', () => {
  beforeEach(() => localStorage.clear())

  it('round trips a site, keyed by lower case domain', () => {
    saveSiteCache('Site.Example', site)
    expect(loadHubCache()).toEqual({ 'site.example': site })
  })

  it('keeps other sites when one is saved', () => {
    saveSiteCache('a.example', site)
    saveSiteCache('b.example', site)
    expect(Object.keys(loadHubCache()).sort()).toEqual(['a.example', 'b.example'])
  })

  it('drops corrupt JSON and the wrong shape', () => {
    localStorage.setItem('pyobs_hub_cache', '{nope')
    expect(loadHubCache()).toEqual({})
    localStorage.setItem('pyobs_hub_cache', '[1]')
    expect(loadHubCache()).toEqual({})
    localStorage.setItem('pyobs_hub_cache', JSON.stringify({ 'a.example': { hosts: 'x' }, 'b.example': site }))
    expect(loadHubCache()).toEqual({ 'b.example': site })
  })

  it('drops counts that are not whole numbers, or have no time', () => {
    localStorage.setItem(
      'pyobs_hub_cache',
      JSON.stringify({
        'a.example': { hosts: [{ name: 'a', label: 'A', counts: { ...counts, running: -1 }, at: 5 }] },
        'b.example': { hosts: [{ name: 'a', label: 'A', counts, at: null }] },
      }),
    )
    expect(loadHubCache()['a.example']?.hosts[0]).toEqual({ name: 'a', label: 'A', counts: null, at: null })
    expect(loadHubCache()['b.example']?.hosts[0]).toEqual({ name: 'a', label: 'A', counts: null, at: null })
  })

  it('is cleared on sign-out', () => {
    saveSiteCache('a.example', site)
    clearHubCache()
    expect(loadHubCache()).toEqual({})
  })
})

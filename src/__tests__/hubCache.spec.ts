import { describe, it, expect, beforeEach } from 'vitest'
import { clearHubCache, loadHubCache, removeSiteCache, saveSiteCache } from '../features/hub/hubCache'

const counts = { total: 5, running: 3, problems: 1, stopped: 1 }
const site = { hosts: [{ name: 'a', label: 'A', counts, problems: [{ name: 'focus', status: 'failed' as const }], at: 1000 }] }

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
    expect(loadHubCache()['a.example']?.hosts[0]).toEqual({ name: 'a', label: 'A', counts: null, problems: [], at: null })
    expect(loadHubCache()['b.example']?.hosts[0]).toEqual({ name: 'a', label: 'A', counts: null, problems: [], at: null })
  })

  it('reads a host saved before problems were kept as having none, and drops bad entries', () => {
    const bad = [{ name: 'x', status: 'failed' }, { name: 'y', status: 'weird' }, { status: 'failed' }, 'z']
    localStorage.setItem(
      'pyobs_hub_cache',
      JSON.stringify({
        'a.example': { hosts: [{ name: 'a', label: 'A', counts, at: 5 }] },
        'b.example': { hosts: [{ name: 'a', label: 'A', counts, problems: bad, at: 5 }] },
      }),
    )
    expect(loadHubCache()['a.example']?.hosts[0]?.problems).toEqual([])
    expect(loadHubCache()['b.example']?.hosts[0]?.problems).toEqual([{ name: 'x', status: 'failed' }])
  })

  it('is cleared on sign-out', () => {
    saveSiteCache('a.example', site)
    clearHubCache()
    expect(loadHubCache()).toEqual({})
  })

  it('removes one site and keeps the others', () => {
    saveSiteCache('a.example', site)
    saveSiteCache('b.example', site)
    removeSiteCache('A.Example')
    expect(Object.keys(loadHubCache())).toEqual(['b.example'])
  })

  it('round trips when the host list was read, and ignores a bad time', () => {
    saveSiteCache('a.example', { ...site, hostsAt: 5000 })
    expect(loadHubCache()['a.example']?.hostsAt).toBe(5000)
    localStorage.setItem('pyobs_hub_cache', JSON.stringify({ 'a.example': { ...site, hostsAt: 'soon' } }))
    expect(loadHubCache()['a.example']?.hostsAt).toBeUndefined()
  })

  describe('observation part', () => {
    const observation = {
      current: { task: 'M31', name: 'Andromeda', start: 1, end: 2 },
      next: null,
      superuser: false,
      at: 5,
    }

    it('round trips with the site', () => {
      saveSiteCache('a.example', { ...site, observation })
      expect(loadHubCache()['a.example']?.observation).toEqual(observation)
    })

    it('is dropped alone when it does not fit, the hosts stay', () => {
      localStorage.setItem(
        'pyobs_hub_cache',
        JSON.stringify({ 'a.example': { ...site, observation: { ...observation, current: { task: 'M31' } } } }),
      )
      const loaded = loadHubCache()['a.example']
      expect(loaded?.observation).toBeUndefined()
      expect(loaded?.hosts).toEqual(site.hosts)
    })

    it('reads an older cache without one', () => {
      saveSiteCache('a.example', site)
      expect(loadHubCache()['a.example']).toEqual(site)
    })
  })

  describe('weather part', () => {
    const weather = { good: false, bad: ['wind'], time: 5, at: 9 }

    it('round trips with the site', () => {
      saveSiteCache('a.example', { ...site, weather })
      expect(loadHubCache()['a.example']?.weather).toEqual(weather)
    })

    it('keeps a null verdict and a null time', () => {
      saveSiteCache('a.example', { ...site, weather: { good: null, bad: [], time: null, at: 9 } })
      expect(loadHubCache()['a.example']?.weather).toEqual({ good: null, bad: [], time: null, at: 9 })
    })

    it('drops the weather alone when it does not fit', () => {
      for (const bad of [{ ...weather, good: 'yes' }, { ...weather, at: 'x' }, { ...weather, bad: 'wind' }, { ...weather, time: 'x' }, 'x']) {
        localStorage.setItem('pyobs_hub_cache', JSON.stringify({ 'a.example': { ...site, weather: bad } }))
        const loaded = loadHubCache()['a.example']
        expect(loaded?.weather).toBeUndefined()
        expect(loaded?.hosts).toEqual(site.hosts)
      }
    })

    it('leaves out the entries of bad that are not text', () => {
      localStorage.setItem('pyobs_hub_cache', JSON.stringify({ 'a.example': { ...site, weather: { ...weather, bad: ['wind', 3, null] } } }))
      expect(loadHubCache()['a.example']?.weather?.bad).toEqual(['wind'])
    })
  })
})

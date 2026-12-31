import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Router } from 'vue-router'
import { useSiteList } from '../composables/useSiteList'
import { siteNavEntries } from '../features/hub/siteNav'
import { goUp, leave } from '../utils/navigateBack'
import type { SiteInfo } from '../utils/siteInfo'

const D = 'site.example'
const service = (type: string, more: object = {}) => ({ type, url: `https://${type}.${D}/`, api: `https://${type}.${D}/api/`, ...more })
const tabs = (services: object[], allowed: (url: string) => boolean = () => true) =>
  siteNavEntries(D, { version: 1, services } as unknown as SiteInfo, allowed).map((e) => e.tab)

describe('entries of the bar', () => {
  const all = ['admin', 'webcam', 'weather', 'pipeline', 'archive', 'portal'].map((t) => service(t, { webcam: { name: 'Inside' }, pipeline: { site: 's' } }[t] ?? {}))
  it('one per thing to do, in a fixed order', () => {
    expect(tabs(all)).toEqual(['overview', 'logs', 'xmpp', 'schedule', 'tasks', 'archive', 'reduction', 'weather', 'webcams'])
    expect(tabs([...all, service('webcam', { name: 'All sky' }), service('other')])).toHaveLength(9)
    expect(tabs([])).toEqual(['overview'])
    expect(siteNavEntries(D, undefined, () => true)).toHaveLength(1)
  })
  it('the modules with a web-admin, an XMPP server in the site file or a saved login', () => {
    const site = { version: 1, services: [service('portal')], xmpp: { websocket: `wss://${D}/ws` } } as unknown as SiteInfo
    expect(siteNavEntries(D, site, () => true).map((e) => e.tab)).toEqual(['overview', 'logs', 'xmpp', 'schedule', 'tasks'])
    useSiteList().addLogin(`tim@${D}`)
    expect(tabs([])).toEqual(['overview', 'logs', 'xmpp'])
    useSiteList().removeLogin(`tim@${D}`)
    expect(tabs([])).toEqual(['overview'])
  })
  it('reservations only where the site file says so, right after the tasks', () => {
    expect(tabs([service('portal', { reservations: true }), service('weather')])).toEqual(['overview', 'schedule', 'tasks', 'reservations', 'weather'])
    expect(tabs([service('portal', { reservations: true })], () => false)).toEqual(['overview'])
    expect(tabs([service('admin', { reservations: true })])).not.toContain('reservations')
  })
  it('no archive without the portal, whose observations it shows', () => {
    expect(tabs([service('archive')])).toEqual(['overview'])
  })
  it('public services stay when no token may go to the site, the others go', () => {
    expect(tabs(all, () => false)).toEqual(['overview', 'weather', 'webcams'])
    expect(tabs([service('admin', { api: undefined }), service('portal', { api: undefined })])).toEqual(['overview'])
  })
})

describe('back', () => {
  const router = { back: vi.fn(), replace: vi.fn() }
  const from = (back: unknown) => {
    router.back.mockClear()
    router.replace.mockClear()
    window.history.replaceState({ back }, '')
    return router as unknown as Router
  }
  const went = () => (router.back.mock.calls.length ? 'back' : router.replace.mock.calls[0]?.[0])
  afterEach(() => window.history.replaceState(null, ''))

  it('from a detail page: back in the history only if that is its page', () => {
    goUp(from('/portal/a/schedule?night=2026-12-22'), '/portal/a/schedule')
    expect(went()).toBe('back')
    goUp(from('/portal/a/tasks/M31'), '/portal/a')
    expect(went()).toBe('/portal/a')
    goUp(from('/reservations/a'), '/xmpp/a', '/logs/a', '/reservations/a')
    expect(went()).toBe('back')
    goUp(from(null), '/portal/a')
    expect(went()).toBe('/portal/a')
  })
  it('from a service: to the overview or the page outside, not to another service or the sign-in', () => {
    for (const back of ['/site/a', '/more', '/', '/hub']) {
      leave(from(back), '/site/a')
      expect(went(), back).toBe('back')
    }
    for (const back of ['/portal/a/tasks/new', '/admin/a/h/m', '/reduction/a', '/site/b', '/xmpp/a', '/logs/a', '/reservations/a', '/webcams/a', '/account?returnTo=x', '/auth/callback', null]) {
      leave(from(back), '/site/a')
      expect(went(), String(back)).toBe('/site/a')
    }
  })
})

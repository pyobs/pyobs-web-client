import { describe, expect, it, vi } from 'vitest'
import { archiveIn, exposureText, fetchHeaders, framesOf, listFrames, parseFrame, parseFramePage, parseHeaders } from '../features/archive/api'
import type { PortalRequest } from '../features/portal/adapter'
import { fetchObservation, lastObservations } from '../features/portal/api'
import { mayHaveFrames, parseObservation } from '../features/portal/observations'
import { parseSiteInfo } from '../utils/siteInfo'

const T = Date.UTC(2026, 11, 25)
const RAW = {
  id: 7, basename: 'monetn_1', INSTRUME: 'fl01', DATE_OBS: '2026-12-25T00:00:00', OBSTYPE: 'object', FILTER: 'V', OBJECT: 'M51', EXPTIME: 60, binning: '1x1', RLEVEL: 0,
}
const adapter = (answer: (path: string, o?: PortalRequest) => unknown, status = 200) => {
  const request = vi.fn(async (path: string, o?: PortalRequest) => ({ status, data: answer(path, o), available: true }))
  return { request, signedIn: () => true }
}

describe('archive in the site file', () => {
  const parse = (services: unknown[]) => parseSiteInfo({ version: 1, services }, 'site.example')
  it('may be on another domain, https only, and nothing else may', () => {
    const archive = { type: 'archive', url: 'https://archive.other.org/', api: 'https://archive.other.org/', site: 'monetn' }
    expect(parse([archive]).site?.services).toEqual([archive])
    expect(parse([{ ...archive, url: 'http://archive.other.org/' }]).site?.services).toEqual([])
    expect(parse([{ ...archive, api: 'ftp://archive.other.org/' }]).site?.services[0]?.api).toBeUndefined()
    expect(parse([{ ...archive, type: 'portal' }, { ...archive, type: 'weather' }]).site?.services).toEqual([])
    // only an archive has a `site`
    expect(parse([{ type: 'portal', url: 'https://p.site.example/', site: 'x' }]).site?.services[0]).not.toHaveProperty('site')
  })
  it('is only used where the login token may go', () => {
    const site = { services: [{ type: 'archive', url: 'https://a.org/x', site: 'monetn' }] }
    expect(archiveIn(site, () => true)).toEqual({ api: 'https://a.org/x/', site: 'monetn' })
    expect(archiveIn(site, () => false)).toBeNull()
    // the real rule, with no login server known
    expect(archiveIn(site)).toBeNull()
    expect(archiveIn({ services: [] }, () => true)).toBeNull()
    expect(archiveIn(undefined, () => true)).toBeNull()
  })
})

describe('frames', () => {
  it('reads a frame, times are UTC', () => {
    expect(parseFrame(RAW)).toEqual({ id: 7, name: 'monetn_1', instrument: 'fl01', time: T, type: 'object', filter: 'V', object: 'M51', exposure: 60, binning: '1x1' })
    expect(parseFrame({ ...RAW, DATE_OBS: '2026-12-25T01:00:00+01:00', FILTER: null, OBJECT: null, EXPTIME: 'x' })).toMatchObject({ time: T, filter: '', object: '', exposure: null })
  })
  it('leaves out what does not fit, but counts it for the next page', () => {
    expect(parseFramePage({ count: 5, results: [RAW, { id: 'x' }, { ...RAW, DATE_OBS: null }, null] })).toMatchObject({ count: 5, size: 4, frames: [{ id: 7 }] })
    for (const raw of [null, [], {}, { results: [] }, { count: 1 }]) expect(parseFramePage(raw)).toBeNull()
  })
  it('reads headers of every type', () => {
    expect(parseHeaders({ results: [{ key: 'A', value: 1.5 }, { key: 'B', value: true }, { key: 'C', value: null }, { value: 1 }] })).toEqual([{ key: 'A', value: '1.5' }, { key: 'B', value: 'true' }, { key: 'C', value: '' }])
    expect(parseHeaders([])).toBeNull()
  })
  it('asks for number, time with 5 minutes around, and site', () => {
    const obs = { start: T, end: T + 600_000, obsnum: '20261224-002' }
    expect(framesOf(obs, 'monetn')).toEqual({ start: '2026-12-24T23:55:00.000Z', end: '2026-12-25T00:15:00.000Z', OBSNUM: '20261224-002', SITE: 'monetn' })
    expect(Object.keys(framesOf({ ...obs, obsnum: null }))).toEqual(['start', 'end'])
  })
  it('sends the filter with level and page', async () => {
    const api = adapter(() => ({ count: 1, results: [RAW] }))
    expect(await listFrames(api, { SITE: 'monetn' }, 'reduced', 100)).toMatchObject({ ok: true, value: { count: 1 } })
    expect(api.request.mock.calls[0]).toMatchObject(['frames/', { params: { SITE: 'monetn', RLEVEL: '1', offset: '100', limit: '100', sort: 'DATE_OBS', order: 'asc' } }])
    await fetchHeaders(api, 7)
    expect(api.request.mock.calls[1]?.[0]).toBe('frames/7/headers/')
  })
  it('a 401 with a login is "no access"', async () => {
    expect(await listFrames(adapter(() => ({ detail: 'no' }), 401), {}, 'raw')).toMatchObject({ ok: false, error: { kind: 'noAccess' } })
  })
  it('writes exposure times', () => {
    expect([exposureText(60), exposureText(0.25), exposureText(1.23456), exposureText(null)]).toEqual(['60 s', '0.25 s', '1.235 s', ''])
  })
})

describe('last observations', () => {
  const obs = (id: number, hours: number) => ({ id, task: 'T', state: 'completed', start: new Date(T - hours * 3_600_000).toISOString(), end: new Date(T - hours * 3_600_000 + 60_000).toISOString(), obsnum: `n-${id}` })
  it('newest first, cut to the number', async () => {
    const api = adapter(() => ({ count: 3, results: [obs(1, 3), obs(2, 2), obs(3, 1)] }))
    const result = await lastObservations(api, 2, T)
    expect(result.ok && result.value.map((o) => o.id)).toEqual([3, 2])
    expect(api.request).toHaveBeenCalledTimes(1)
    expect(api.request.mock.calls[0]?.[1]?.params).toMatchObject({ state: 'completed,aborted,failed', end_after: '2026-12-18T00:00:00.000Z' })
  })
  it('looks further back if there are too few, and passes an error on', async () => {
    const api = adapter((_p, o) => ({ count: 1, results: o?.params?.end_after?.startsWith('2026-12') ? [] : [obs(1, 900)] }))
    const result = await lastObservations(api, 10, T)
    expect(result.ok && result.value.map((o) => o.id)).toEqual([1])
    expect(api.request).toHaveBeenCalledTimes(2)
    expect(await lastObservations(adapter(() => null, 500), 10, T)).toMatchObject({ ok: false })
  })
  it('one by its id, with its number', async () => {
    const api = adapter(() => obs(4, 1))
    expect(await fetchObservation(api, 4)).toMatchObject({ ok: true, value: { id: 4, obsnum: 'n-4' } })
    expect(api.request.mock.calls[0]?.[0]).toBe('observations/4/')
    expect(parseObservation({ ...obs(4, 1), obsnum: null })?.obsnum).toBeNull()
  })
  it('only what was observed can have frames', () => {
    const of = (state: string) => mayHaveFrames(parseObservation({ ...obs(1, 1), state })!)
    expect(['completed', 'aborted', 'failed', 'pending', 'canceled', 'in_progress'].map(of)).toEqual([true, true, true, false, false, false])
  })
})

import { describe, expect, it, vi } from 'vitest'
import { parseLogLine, linesFromLevel } from '../features/admin/logLine'
import type { PortalRequest } from '../features/portal/adapter'
import { fetchLog, fetchNight, listNights, parseLog, parseNight, parseNightDetails, parseNightPage, pipelineIn, type Master, type Night } from '../features/reduction/api'
import { byDeviation, foldRepeats, framesText, isActive, nightText, overviewLine, problems, statusLabel, statusTone } from '../features/reduction/text'
import { parseSiteInfo } from '../utils/siteInfo'

const RAW = {
  id: 7, date: '2026-12-24', status: 'COMPLETED', started_at: '2026-12-25T15:00:00+00:00', finished_at: '2026-12-25T16:15:00+00:00',
  frames: { total: 826, done: 826, failed: 0 }, masters: 13, deviating: 0, rejected: 0,
}
const night = (more: object = {}): Night => parseNight({ ...RAW, ...more })!
const frames = (total: number, done = total, failed = 0) => ({ frames: { total, done, failed } })

describe('pipeline in the site file', () => {
  const entry = { type: 'pipeline', url: 'https://pipeline.other.org/', api: 'https://pipeline.other.org/api/', site: 'monetn' }
  it('may be on another domain, https only', () => {
    const parse = (service: object) => parseSiteInfo({ version: 1, services: [service] }, 'site.example').site?.services
    expect(parse(entry)).toEqual([entry])
    expect(parse({ ...entry, url: 'http://pipeline.other.org/' })).toEqual([])
  })
  it('needs the name of the site and a domain that may get the login token', () => {
    expect(pipelineIn({ services: [entry] }, () => true)).toEqual({ api: 'https://pipeline.other.org/api/', site: 'monetn' })
    expect(pipelineIn({ services: [{ ...entry, site: undefined }] }, () => true)).toBeNull()
    expect(pipelineIn({ services: [entry] }, () => false)).toBeNull()
    expect(pipelineIn({ services: [entry] })).toBeNull()
    expect(pipelineIn(undefined, () => true)).toBeNull()
  })
})

describe('answers of the pipeline', () => {
  it('reads a night', () => {
    expect(parseNight(RAW)).toEqual({
      id: 7, date: '2026-12-24', status: 'COMPLETED', started: Date.UTC(2026, 11, 25, 15), finished: Date.UTC(2026, 11, 25, 16, 15),
      ...frames(826), masters: 13, deviating: 0, rejected: 0,
    })
    expect(parseNight({ id: 1, date: '2026-12-24', status: 'PENDING', started_at: null, frames: 'x', masters: -1 })).toMatchObject({ started: null, finished: null, ...frames(0), masters: 0 })
    for (const raw of [null, [], {}, { ...RAW, id: 'x' }, { ...RAW, date: 'today' }, { ...RAW, status: null }]) expect(parseNight(raw)).toBeNull()
  })
  it('reads a page, and counts entries it leaves out for the next one', () => {
    const site = { site: 'monetn', name: 'x', enabled: true, next_run: '2026-12-27T16:56:23+00:00' }
    expect(parseNightPage({ site, count: 9, results: [RAW, { id: 'x' }] })).toMatchObject({ site: { enabled: true, nextRun: Date.UTC(2026, 11, 27, 16, 56, 23) }, count: 9, size: 2, nights: [{ id: 7 }] })
    expect(parseNightPage({ site: { enabled: false, next_run: null }, count: 0, results: [] })?.site).toEqual({ enabled: false, nextRun: null })
    for (const raw of [null, {}, { site, results: [] }, { count: 1, results: [] }]) expect(parseNightPage(raw)).toBeNull()
  })
  it('reads the details, also when lists are missing', () => {
    const details = parseNightDetails({
      ...RAW,
      calibs: [{ image_type: 'bias', instrument: 'gf01', binning: '1x1', filter: null, exptime: null, filename: 'b.fits', check: null, deviates: null }, 'x'],
      rejected_frames: [{ filename: 'r.fits', reason: 'level', action: 'marked invalid' }],
      failed_frames: [{ filename: 'f.fits', error: null }],
      attempts: [{ id: 3, status: 'FAILED', started_at: null, finished_at: null }, { id: null }],
    })!
    expect(details.calibs).toEqual([{ type: 'bias', instrument: 'gf01', binning: '1x1', filter: '', exposure: null, name: 'b.fits', check: '', deviates: false }])
    expect(details.failedFrames).toEqual([{ name: 'f.fits', error: '' }])
    expect(details.attempts).toHaveLength(1)
    expect(parseNightDetails(RAW)).toMatchObject({ calibs: [], rejectedFrames: [], failedFrames: [], attempts: [] })
    expect(parseNightDetails({ calibs: [] })).toBeNull()
  })
  it('asks for one site, page and log', async () => {
    const answers: unknown[] = [{ site: {}, count: 0, results: [] }, RAW, { log: 'a\nb', truncated: true }, { log: '' }]
    const request = vi.fn(async (_path: string, _options?: PortalRequest) => ({ status: 200, data: answers.shift(), available: true }))
    const api = { request, signedIn: () => true }
    await listNights(api, 'monetn', 30)
    await fetchNight(api, 7)
    expect(await fetchLog(api, 7, true)).toEqual({ ok: true, value: { lines: ['a', 'b'], truncated: true } })
    expect(await fetchLog(api, 7, false)).toEqual({ ok: true, value: { lines: [], truncated: false } })
    expect(request.mock.calls.map(([path, o]) => [path, o?.params])).toEqual([
      ['periods/', { site: 'monetn', limit: '30', offset: '30' }],
      ['periods/7/', undefined],
      ['periods/7/log/', { level: 'warning' }],
      ['periods/7/log/', {}],
    ])
    expect(parseLog({})).toBeNull()
  })
})

describe('what is said about a night', () => {
  it('states', () => {
    expect([statusLabel('COMPLETED_WITH_ERRORS'), statusTone('FAILED'), statusLabel('NEW_STATE'), statusTone('NEW_STATE')]).toEqual(['errors', 'danger', 'new state', 'secondary'])
    expect(['RUNNING', 'QUEUED', 'PENDING', 'COMPLETED'].map(isActive)).toEqual([true, true, false, false])
    expect([nightText('2026-12-24'), nightText('2026-12-24', true)]).toEqual(['24 Dec', 'Thu, 24 Dec 2026'])
  })
  it('frames', () => {
    const said = (more: object) => framesText(night(more))
    expect(said({})).toBe('826 frames')
    expect(said(frames(0))).toBe('no frames')
    expect(said(frames(2, 2, 1))).toBe('1 frame')
    expect(said({ status: 'RUNNING', ...frames(826, 412) })).toBe('412 of 826 frames')
    expect(said({ status: 'RUNNING', ...frames(0) })).toBe('preparing')
    expect(said({ status: 'CANCELLED', ...frames(826, 10) })).toBe('10 of 826 frames')
    for (const status of ['PENDING', 'FAILED', 'CANCELLED']) expect(said({ status, ...frames(0) }), status).toBe('')
  })
  it('problems, worst first', () => {
    expect(problems(night())).toEqual([])
    expect(problems(night({ status: 'COMPLETED_WITH_ERRORS', ...frames(9, 9, 3), deviating: 1 }))).toEqual([{ text: '3 failed frames', tone: 'danger' }, { text: '1 master to check', tone: 'warning' }])
    // a master that failed is only in the log
    expect(problems(night({ status: 'COMPLETED_WITH_ERRORS' }))).toEqual([{ text: 'errors, see the log', tone: 'danger' }])
  })
  it('the line on the overview', () => {
    const on = { enabled: true, nextRun: null }
    const line = (more: object) => overviewLine(on, night(more))
    expect(line({})).toEqual({ text: 'Reduction of 24 Dec: 826 frames', tone: 'plain' })
    expect(line(frames(0))).toEqual({ text: 'Reduction of 24 Dec: no frames', tone: 'plain' })
    expect(line({ status: 'COMPLETED_WITH_ERRORS', ...frames(9, 9, 3) })).toEqual({ text: 'Reduction of 24 Dec: 6 frames, 3 failed frames', tone: 'danger' })
    expect(line({ deviating: 2 })).toEqual({ text: 'Reduction of 24 Dec: 826 frames, 2 masters to check', tone: 'warning' })
    expect(line({ status: 'RUNNING', ...frames(9, 4) }).text).toBe('Reduction of 24 Dec: running, 4 of 9 frames')
    expect(line({ status: 'PENDING', ...frames(0) }).text).toBe('Reduction of 24 Dec: waiting')
    expect(line({ status: 'FAILED', ...frames(0) })).toEqual({ text: 'Reduction of 24 Dec: failed', tone: 'danger' })
    expect(overviewLine({ enabled: false, nextRun: null }, night()).text).toBe('Reduction: switched off')
    expect(overviewLine(on, undefined).text).toBe('Reduction: no nights yet')
  })
  it('deviating masters first', () => {
    const master = (name: string, deviates: boolean) => ({ name, deviates }) as Master
    expect(byDeviation([master('a', false), master('b', true), master('c', false)]).map((m) => m.name)).toEqual(['b', 'a', 'c'])
  })
})

describe('log of a run', () => {
  const line = (s: number, level: string, message: string) => `2026-12-26 13:52:${String(s).padStart(2, '0')},187 ${level} pyobs.utils.pipeline.reduction: ${message}`
  it('takes a line apart', () => {
    expect(parseLogLine(line(5, 'WARNING', 'Some: thing'))).toMatchObject({ time: '2026-12-26T13:52:05Z', level: 'warning', source: 'pyobs.utils.pipeline.reduction', message: 'Some: thing', module: '', host: '' })
    expect(parseLogLine('2026-12-26 13:52:23,187 WARNING celery.redirected: ')).toMatchObject({ level: 'warning', message: '' })
    // web-admin's own lines are still read the same way
    expect(parseLogLine('2026-12-24 14:02:11 [INFO] (camera) file.py:412 done')).toMatchObject({ level: 'info', module: 'camera', source: 'file.py:412', message: 'done' })
    expect(linesFromLevel([line(1, 'INFO', 'a'), line(2, 'ERROR', 'b'), 'Traceback'], 'warning')).toHaveLength(2)
  })
  it('says a repeated line once', () => {
    const nan = [1, 2, 3].map((s) => line(s, 'WARNING', 'nan'))
    expect(foldRepeats([...nan, line(4, 'ERROR', 'x'), line(5, 'WARNING', 'nan'), line(6, 'WARNING', 'nan')])).toEqual([
      nan[0], '… the same 2 more times', line(4, 'ERROR', 'x'), line(5, 'WARNING', 'nan'), '… the same once more',
    ])
    // lines without a time (a traceback) are never folded, and separate what is around them
    expect(foldRepeats(['  x', '  x', nan[0]!, '  y', nan[1]!])).toHaveLength(5)
    expect(foldRepeats([])).toEqual([])
  })
})

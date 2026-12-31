import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchPreview, newestFrame } from '../features/archive/api'
import { createLatestImage, firstOf, imageAge, imageProblem, imageTitle, LATEST_INTERVAL_MS, type ImageInfo } from '../features/hub/latestImage'
import type { PortalRequest } from '../features/portal/adapter'
import type { TaskError, TaskResult } from '../features/portal/api'

const T = Date.UTC(2026, 11, 27, 3)
const info = (id: string): ImageInfo => ({ id, time: T, title: 'M51', details: 'V · 60 s' })
const ok = <V>(value: V): TaskResult<V> => ({ ok: true, value })
const failed = (kind: 'unavailable' | 'noAccess'): TaskResult<never> => ({ ok: false, error: { kind, message: '' } as TaskError })

describe('the newest frame of an archive', () => {
  const adapter = (data: unknown) => {
    const request = vi.fn(async (_path: string, _o?: PortalRequest) => ({ status: 200, data, available: true }))
    return { request, signedIn: () => true }
  }
  it('is the last raw one of this site, whatever its type', async () => {
    const api = adapter({ count: 9, results: [{ id: 7, DATE_OBS: '2026-12-27T03:00:00', OBJECT: 'M51', EXPTIME: 60 }] })
    expect(await newestFrame(api, 'monetn')).toMatchObject({ ok: true, value: { id: 7, time: T } })
    expect(api.request).toHaveBeenCalledWith('frames/', expect.objectContaining({
      params: { SITE: 'monetn', RLEVEL: '0', sort: 'DATE_OBS', order: 'desc', limit: '1' },
    }))
    expect(await newestFrame(adapter({ count: 0, results: [] }), 'monetn')).toEqual(ok(null))
  })
  it('has a preview that is asked for as an image', async () => {
    const api = adapter('data:image/png;base64,AA==')
    expect(await fetchPreview(api, 7)).toEqual(ok('data:image/png;base64,AA=='))
    expect(api.request).toHaveBeenCalledWith('frames/7/preview/', expect.objectContaining({ image: true, params: { size: '800' } }))
  })
})

describe('the title of an image', () => {
  it.each([
    ['object', 'M51', 'M51'],
    ['', 'M51', 'M51'],
    ['object', '', 'name'],
    // the last target can still be in the header
    ['dark', 'M51', 'Dark'],
    ['bias', '', 'Bias'],
    ['skyflat', '', 'Sky flat'],
    ['focus', 'M51', 'M51 (focus)'],
    ['acquisition', '', 'name (acquisition)'],
    ['constructor', 'M51', 'M51 (constructor)'],
  ])('type "%s" of "%s": %s', (type, object, title) => expect(imageTitle(type, object, 'name')).toBe(title))
})

describe('the first source with an image', () => {
  const source = (newest: TaskResult<ImageInfo | null>) => ({ newest: vi.fn(async () => newest), load: vi.fn(async (id: string) => ok(`data:${id}`)) })

  it('is asked alone, and gives the picture', async () => {
    const module = source(ok(info('a')))
    const archive = source(ok(info('1')))
    const both = firstOf({ module, archive })!
    expect(await both.newest()).toEqual(ok(info('module:a')))
    expect(archive.newest).not.toHaveBeenCalled()
    expect(await both.load('module:a')).toEqual(ok('data:a'))
    expect(await both.load('archive:1')).toEqual(ok('data:1'))
    expect(archive.load).toHaveBeenCalledWith('1')
    expect(await both.load('other:1')).toMatchObject({ ok: false })
  })

  it.each([['no image', ok(null)], ['no access', failed('noAccess')], ['no answer', failed('unavailable')]])('is the next one after %s', async (_name, result) => {
    expect(await firstOf({ module: source(result), archive: source(ok(info('1'))) })!.newest()).toEqual(ok(info('archive:1')))
  })

  it('is the next one after one that throws', async () => {
    const module = { ...source(ok(null)), newest: () => Promise.reject(new Error('no')) }
    expect(await firstOf({ module, archive: source(ok(info('1'))) })!.newest()).toEqual(ok(info('archive:1')))
  })

  it('says the last problem if none has an image', async () => {
    const newest = (a: TaskResult<null>, b: TaskResult<null>) => firstOf({ module: source(a), archive: source(b) })!.newest()
    expect(await newest(ok(null), ok(null))).toEqual(ok(null))
    expect(await newest(failed('unavailable'), failed('noAccess'))).toEqual(failed('noAccess'))
    expect(await newest(failed('unavailable'), ok(null))).toEqual(failed('unavailable'))
  })

  it('is the only one there is, or none', async () => {
    expect(await firstOf({ module: null, archive: source(ok(info('1'))) })!.newest()).toEqual(ok(info('archive:1')))
    expect(firstOf({ module: null, archive: null })).toBeNull()
  })
})

describe('the latest image', () => {
  beforeEach(() => void vi.useFakeTimers({ now: T }))
  afterEach(() => void vi.useRealTimers())
  const settle = () => vi.advanceTimersByTimeAsync(0)
  const setup = () => {
    const source = {
      newest: vi.fn(async (): Promise<TaskResult<ImageInfo | null>> => ok(info('1'))),
      load: vi.fn(async (id: string): Promise<TaskResult<string>> => ok(`data:${id}`)),
    }
    return { source, latest: createLatestImage(async () => source) }
  }

  it('asks every minute and loads the picture only for a new one', async () => {
    const { source, latest } = setup()
    latest.start()
    await settle()
    expect(latest.image.value).toEqual({ ...info('1'), url: 'data:1' })
    await vi.advanceTimersByTimeAsync(LATEST_INTERVAL_MS)
    expect(source.newest).toHaveBeenCalledTimes(2)
    expect(source.load).toHaveBeenCalledTimes(1)
    source.newest.mockResolvedValue(ok(info('2')))
    await vi.advanceTimersByTimeAsync(LATEST_INTERVAL_MS)
    expect(latest.image.value?.url).toBe('data:2')
    latest.stop()
    await vi.advanceTimersByTimeAsync(10 * LATEST_INTERVAL_MS)
    expect(source.newest).toHaveBeenCalledTimes(3)
  })

  it('keeps the last image, with its own caption, when a newer one cannot be loaded', async () => {
    const { source, latest } = setup()
    latest.start()
    await settle()
    source.newest.mockResolvedValue(ok(info('2')))
    source.load.mockResolvedValueOnce(failed('unavailable'))
    await latest.refresh()
    expect(latest.image.value?.id).toBe('1')
    expect(latest.error.value?.kind).toBe('unavailable')
    await latest.refresh()
    expect(latest.image.value?.id).toBe('2')
    expect(latest.error.value).toBeNull()
    latest.stop()
  })

  it('asks nothing while paused, and at once afterwards if it is due', async () => {
    const { source, latest } = setup()
    latest.start()
    await settle()
    latest.setPaused(true)
    await vi.advanceTimersByTimeAsync(5 * LATEST_INTERVAL_MS)
    expect(source.newest).toHaveBeenCalledTimes(1)
    latest.setPaused(false)
    await settle()
    expect(source.newest).toHaveBeenCalledTimes(2)
    latest.stop()
  })

  it('is nothing without a source or without images', async () => {
    const none = createLatestImage(async () => null)
    none.start()
    await settle()
    expect([none.image.value, none.error.value]).toEqual([null, null])
    none.stop()
    const { source, latest } = setup()
    source.newest.mockResolvedValue(ok(null))
    latest.start()
    await settle()
    expect([latest.image.value, latest.error.value]).toEqual([null, null])
    latest.stop()
  })

  it('does not step back to an older image from another source', async () => {
    const { source, latest } = setup()
    const next = async (id: string, minutes: number) => {
      source.newest.mockResolvedValue(ok({ ...info(id), time: T + minutes * 60_000 }))
      await latest.refresh()
      return latest.image.value?.id
    }
    latest.start()
    await settle()
    expect(await next('module:b', 10)).toBe('module:b')
    // the same exposure or an older one from the archive
    expect(await next('archive:1', 10)).toBe('module:b')
    expect(await next('archive:1', 5)).toBe('module:b')
    expect(latest.error.value).toBeNull()
    expect(source.load).toHaveBeenCalledTimes(2)
    expect(await next('archive:2', 15)).toBe('archive:2')
    // the same source is always right
    expect(await next('archive:3', 1)).toBe('archive:3')
    latest.stop()
  })

  it('says how old it is, and only what is worth saying about a problem', () => {
    expect(imageAge(T, T + 3 * 60_000)).toBe('3 min ago')
    expect(imageAge(T, T + 3 * 86_400_000)).toBe('27 Dec 2026, 03:00 UTC')
    expect(imageProblem(null)).toBeNull()
    expect(imageProblem({ kind: 'noAccess', message: '' })).toBeNull()
    expect(imageProblem({ kind: 'signedOut' })).toBeNull()
    expect(imageProblem({ kind: 'server', status: 500 })).toBe('Latest image: no answer')
  })
})

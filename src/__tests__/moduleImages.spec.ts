import { beforeEach, describe, expect, it, vi } from 'vitest'
import { imageModuleIn, moduleSource, MODULE_TIMEOUT_MS, parseLatest } from '../features/hub/moduleImages'
import { loadImage } from '../features/webcams/useWebcam'
import { keycloakFetch } from '../utils/keycloakFetch'
import { publicFetch } from '../utils/publicFetch'

vi.mock('../utils/keycloakFetch', () => ({ keycloakFetch: vi.fn() }))
vi.mock('../utils/publicFetch', () => ({ publicFetch: vi.fn() }))
vi.mock('../features/webcams/useWebcam', () => ({ loadImage: vi.fn() }))

const URL_ = 'https://site.example/latest-image/'
const LATEST = { id: '3f9c1a7be204', type: 'object', time: '2026-12-27T03:14:07.120Z', object: 'M51', filter: 'V', exposure: 60 }
const INFO = { id: '3f9c1a7be204', time: Date.UTC(2026, 11, 27, 3, 14, 7, 120), title: 'M51', details: 'V · 60 s' }
const answer = (status: number, data: unknown = null) => ({ status, data, available: data !== null })

beforeEach(() => void vi.resetAllMocks())

describe('the image module in the site file', () => {
  const site = (...services: object[]) => ({ services: services as { type: string; url: string }[] })
  it('is public unless it asks for a login, which only goes to an allowed domain', () => {
    expect(imageModuleIn(site({ type: 'webcam', url: URL_ }))).toBeNull()
    expect(imageModuleIn(undefined)).toBeNull()
    expect(imageModuleIn(site({ type: 'image', url: 'https://site.example/latest-image' }), () => false)).toEqual({ url: URL_, login: false })
    expect(imageModuleIn(site({ type: 'image', url: URL_, login: true }), () => true)).toEqual({ url: URL_, login: true })
    expect(imageModuleIn(site({ type: 'image', url: URL_, login: true }), () => false)).toBeNull()
  })
})

describe('the description of the latest image', () => {
  it('is read, with what is missing left out', () => {
    expect(parseLatest(LATEST)).toEqual(INFO)
    expect(parseLatest({ ...LATEST, object: null, filter: null, exposure: null })).toEqual({ ...INFO, title: 'No object name', details: '' })
    expect(parseLatest({ ...LATEST, type: 'dark', object: null })?.title).toBe('Dark')
    expect(parseLatest({ ...LATEST, type: null })?.title).toBe('M51')
    expect(parseLatest({ ...LATEST, filter: null, more: 1 })?.details).toBe('60 s')
  })
  it.each([null, 'text', [], {}, { ...LATEST, id: 5 }, { ...LATEST, id: '' }, { ...LATEST, id: '../admin' }, { ...LATEST, time: null }, { ...LATEST, time: 'today' }])(
    'is refused if broken: %j',
    (raw) => expect(parseLatest(raw)).toBeNull(),
  )
})

describe('a public module', () => {
  const source = moduleSource({ url: URL_, login: false })
  it('is asked without a token, and its picture is shown from its address', async () => {
    vi.mocked(publicFetch).mockResolvedValue(answer(200, LATEST))
    expect(await source.newest()).toEqual({ ok: true, value: INFO })
    expect(publicFetch).toHaveBeenCalledWith(`${URL_}latest.json`, MODULE_TIMEOUT_MS)
    expect(await source.load('abc')).toEqual({ ok: true, value: `${URL_}abc.jpg` })
    expect(loadImage).toHaveBeenCalledWith(`${URL_}abc.jpg`, expect.any(AbortSignal))
    expect(keycloakFetch).not.toHaveBeenCalled()
  })
  it('has no image yet with a 404, everything else is a problem', async () => {
    vi.mocked(publicFetch).mockResolvedValueOnce(answer(404))
    expect(await source.newest()).toEqual({ ok: true, value: null })
    vi.mocked(publicFetch).mockResolvedValueOnce(answer(502))
    expect(await source.newest()).toMatchObject({ ok: false, error: { kind: 'unavailable' } })
    vi.mocked(publicFetch).mockResolvedValueOnce({ ...answer(0), timedOut: true })
    expect(await source.newest()).toMatchObject({ ok: false, error: { kind: 'timeout' } })
    vi.mocked(publicFetch).mockResolvedValueOnce(answer(200, { id: 1 }))
    expect(await source.newest()).toMatchObject({ ok: false, error: { kind: 'unavailable' } })
    // wants a login after all: not the same as a login that has ended
    vi.mocked(publicFetch).mockResolvedValueOnce(answer(401))
    expect(await source.newest()).toMatchObject({ ok: false, error: { kind: 'noAccess' } })
  })
  it('says when the picture cannot be loaded', async () => {
    vi.mocked(loadImage).mockRejectedValue(new Error('no image'))
    expect(await source.load('abc')).toEqual({ ok: false, error: { kind: 'unavailable' } })
  })
})

describe('a module with a login', () => {
  it('gets the token for both, and a 401 does not end the login', async () => {
    const source = moduleSource({ url: URL_, login: true })
    vi.mocked(keycloakFetch).mockResolvedValueOnce(answer(200, LATEST))
    expect(await source.newest()).toEqual({ ok: true, value: INFO })
    vi.mocked(keycloakFetch).mockResolvedValueOnce(answer(200, 'data:image/jpeg;base64,AA=='))
    expect(await source.load('abc')).toEqual({ ok: true, value: 'data:image/jpeg;base64,AA==' })
    expect(keycloakFetch).toHaveBeenNthCalledWith(1, `${URL_}latest.json`, expect.objectContaining({ expireOnRejected: false, timeoutMs: MODULE_TIMEOUT_MS }))
    expect(keycloakFetch).toHaveBeenNthCalledWith(2, `${URL_}abc.jpg`, expect.objectContaining({ expireOnRejected: false, image: true }))
    expect(publicFetch).not.toHaveBeenCalled()
    expect(loadImage).not.toHaveBeenCalled()
  })
})

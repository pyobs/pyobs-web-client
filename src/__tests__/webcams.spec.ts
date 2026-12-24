import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RETRY_MS, TIMEOUT_MS, createWebcam, type ImageLoader } from '../features/webcams/useWebcam'
import { delayAfter, freshUrl, intervalOf, intervalText, loadChoice, removeWebcamChoice, saveChoice, webcamsOf } from '../features/webcams/webcams'
import { MAX_SCALE, WHOLE, clampView, fitted, zoomAt } from '../features/webcams/zoom'

const URL_ = 'https://site.example/webcams/inside'
const cam = (interval: number) => ({ name: 'C', url: URL_, interval })

describe('the webcams of a site', () => {
  it('come from the site file, with defaults', () => {
    const services = [
      { type: 'admin', url: 'https://site.example/admin/' },
      { type: 'webcam', url: URL_, name: 'Inside', interval: 60 },
      { type: 'webcam', url: URL_, interval: 1 },
      { type: 'webcam', url: URL_ },
    ]
    expect(webcamsOf({ services })).toEqual([
      { name: 'Inside', url: URL_, interval: 60 },
      { name: 'Webcam 2', url: URL_, interval: 5 },
      { name: 'Webcam 3', url: URL_, interval: 30 },
    ])
    expect(webcamsOf(undefined)).toEqual([])
  })
  it('are not asked more often than they are worth', () => {
    expect(intervalOf(10, cam(60))).toBe(60)
    expect(intervalOf(300, cam(60))).toBe(300)
    expect(intervalOf(0, cam(60))).toBeNull()
    expect([intervalText(60), intervalText(30), intervalText(90)]).toEqual(['every 1 min', 'every 30 s', 'every 90 s'])
  })
  it('are asked less often after three failures', () => {
    expect([0, 1, 2, 3, 4, 20].map((n) => delayAfter(30, n))).toEqual([30, 30, 30, 60, 120, 300])
    expect(delayAfter(600, 5)).toBe(600)
  })
  it('get a new address every time and keep their own query', () => {
    expect(freshUrl(`${URL_}?res=1`, 5)).toBe(`${URL_}?res=1&t=5`)
  })
  it('remember the interval per site', () => {
    expect(loadChoice('site.example')).toBe(30)
    saveChoice('Site.example', 0)
    expect([loadChoice('site.example'), loadChoice('other.example')]).toEqual([0, 30])
    localStorage.setItem('pyobs_webcams_interval_site.example', '7')
    expect(loadChoice('site.example')).toBe(30)
    removeWebcamChoice('site.example')
    expect(localStorage.length).toBe(0)
  })
})

describe('loading', () => {
  type Job = { url: string; signal: AbortSignal; ok: () => void; fail: () => void }
  let jobs: Job[]
  const load: ImageLoader = (url, signal) =>
    new Promise((resolve, reject) => {
      const fail = () => reject(new Error('no'))
      signal.addEventListener('abort', fail)
      jobs.push({ url, signal, ok: () => resolve(new Image()), fail })
    })
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
  let open: ReturnType<typeof createWebcam>
  const start = (seconds: number | null = 30) => {
    open = createWebcam(URL_, load)
    open.setInterval(seconds)
    open.start()
    return open
  }
  const answer = async (ok = true) => {
    const job = jobs[jobs.length - 1]!
    if (ok) job.ok()
    else job.fail()
    await wait(0)
  }
  beforeEach(() => {
    vi.useFakeTimers()
    jobs = []
  })
  afterEach(() => {
    open.stop()
    vi.useRealTimers()
  })

  it('waits for an answer, however long, and counts the interval from there', async () => {
    const w = start()
    await wait(50_000)
    expect([jobs.length, w.loading.value, w.image.value]).toEqual([1, true, null])
    await answer()
    expect([w.loading.value, w.failed.value, w.image.value !== null]).toEqual([false, false, true])
    await wait(29_999)
    expect(jobs.length).toBe(1)
    await wait(1)
    expect(jobs.length).toBe(2)
    expect(jobs[1]!.url).not.toBe(jobs[0]!.url)
  })
  it('tries once more soon, keeps the last image, and then waits for the interval', async () => {
    const w = start()
    await answer()
    const first = w.image.value
    const at = w.loadedAt.value
    await wait(30_000)
    await answer(false)
    expect([w.loading.value, w.failed.value]).toEqual([true, false])
    await wait(RETRY_MS)
    expect(jobs.length).toBe(3)
    await answer(false)
    expect([w.loading.value, w.failed.value, w.image.value === first, w.loadedAt.value === at]).toEqual([false, true, true, true])
    await wait(30_000)
    expect(jobs.length).toBe(4)
    await answer()
    expect(w.failed.value).toBe(false)
  })
  it('gives up on a camera that hangs', async () => {
    const w = start()
    await wait(TIMEOUT_MS + RETRY_MS)
    expect([jobs.length, jobs[0]!.signal.aborted]).toEqual([2, true])
    await wait(TIMEOUT_MS)
    expect(w.failed.value).toBe(true)
  })
  it('loads with the button, but not twice at a time', async () => {
    const w = start(null)
    await answer()
    await wait(600_000)
    expect(jobs.length).toBe(1)
    void w.refresh()
    void w.refresh()
    expect(jobs.length).toBe(2)
  })
  it('starts the interval anew after the button', async () => {
    const w = start()
    await answer()
    await wait(20_000)
    void w.refresh()
    await answer()
    await wait(29_000)
    expect(jobs.length).toBe(2)
  })
  it('follows a change of the interval at once', async () => {
    const w = start(300)
    await answer()
    await wait(60_000)
    w.setInterval(30)
    await wait(0)
    expect(jobs.length).toBe(2)
    await answer()
    w.setInterval(null)
    await wait(600_000)
    expect(jobs.length).toBe(2)
  })
  it('asks for nothing in the background, and at once afterwards if the image is old', async () => {
    const w = start()
    await answer()
    w.setPaused(true)
    await wait(10_000)
    w.setPaused(false)
    await wait(0)
    expect(jobs.length).toBe(1)
    w.setPaused(true)
    await wait(600_000)
    expect(jobs.length).toBe(1)
    w.setPaused(false)
    await wait(0)
    expect(jobs.length).toBe(2)
  })
  it('does not try again in the background, and goes on afterwards', async () => {
    const w = start()
    w.setPaused(true)
    await answer(false)
    await wait(600_000)
    expect([jobs.length, w.loading.value]).toEqual([1, false])
    w.setPaused(false)
    await wait(0)
    expect(jobs.length).toBe(2)
  })
  it('ends with the screen', async () => {
    const w = start()
    w.stop()
    expect(jobs[0]!.signal.aborted).toBe(true)
    await wait(600_000)
    expect(jobs.length).toBe(1)
  })
})

describe('zoom', () => {
  const box = { width: 400, height: 800 }
  const size = fitted({ width: 1776, height: 1776 }, box)
  it('begins with the whole image', () => {
    expect(size).toEqual({ width: 400, height: 400 })
    expect(fitted({ width: 0, height: 0 }, box)).toEqual({ width: 0, height: 0 })
  })
  it('keeps the point under the finger in place', () => {
    const p = { x: 100, y: -50 }
    const v = zoomAt(WHOLE, 2, p)
    // The image point that was at p: (p - offset) / scale from its centre.
    expect([(p.x - v.x) / v.scale, (p.y - v.y) / v.scale]).toEqual([100, -50])
  })
  it('stays within its limits', () => {
    expect(clampView({ scale: 0.3, x: 50, y: 50 }, size, box)).toEqual(WHOLE)
    expect(zoomAt(WHOLE, 100, { x: 0, y: 0 }).scale).toBe(MAX_SCALE)
    // At 3 it is 1200 wide in 400: 400 to each side. And 1200 high in 800: 200.
    expect(clampView({ scale: 3, x: 999, y: -999 }, size, box)).toEqual({ scale: 3, x: 400, y: -200 })
  })
})

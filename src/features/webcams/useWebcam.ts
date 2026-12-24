import { ref, shallowRef } from 'vue'
import { delayAfter, freshUrl } from './webcams'

// One webcam: loads its image, again after the interval, one request at a time. The last image stays until the next
// one is complete. The caller says when nobody can see it (`setPaused`) and stops it at the end.

export const RETRY_MS = 2_000
// Long, because a big image on a slow connection looks the same as a camera that hangs.
export const TIMEOUT_MS = 60_000

export type ImageLoader = (url: string, signal: AbortSignal) => Promise<HTMLImageElement>

export const loadImage: ImageLoader = (url, signal) =>
  new Promise((resolve, reject) => {
    const image = new Image()
    const end = (): void => {
      image.onload = image.onerror = null
      signal.removeEventListener('abort', abort)
    }
    const abort = (): void => {
      end()
      image.src = ''
      reject(new Error('aborted'))
    }
    image.onload = () => {
      end()
      resolve(image)
    }
    image.onerror = () => {
      end()
      reject(new Error('no image'))
    }
    signal.addEventListener('abort', abort)
    image.referrerPolicy = 'no-referrer'
    image.src = url
  })

export function createWebcam(url: string, load: ImageLoader = loadImage) {
  // The loaded element itself is shown: another one with the same address could ask the camera again.
  const image = shallowRef<HTMLImageElement | null>(null)
  const loadedAt = ref<number | null>(null)
  const loading = ref(false)
  // The last attempt gave no image.
  const failed = ref(false)

  let interval: number | null = null
  let active = false
  let paused = false
  let failures = 0
  // The end of the last attempt.
  let endedAt = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: AbortController | undefined

  async function attempt(): Promise<boolean> {
    const controller = new AbortController()
    running = controller
    const limit = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      const next = await load(freshUrl(url, Date.now()), controller.signal)
      if (!active) return true
      image.value = next
      loadedAt.value = Date.now()
      return true
    } catch {
      return false
    } finally {
      clearTimeout(limit)
    }
  }

  function done(ok: boolean): void {
    if (!active) return
    loading.value = false
    failed.value = !ok
    failures = ok ? 0 : failures + 1
    endedAt = Date.now()
    schedule()
  }

  async function refresh(): Promise<void> {
    if (!active || loading.value) return
    clearTimeout(timer)
    loading.value = true
    if (await attempt()) return done(true)
    if (!active) return
    // Cameras sometimes just don't answer: once more, soon.
    if (paused) return done(false)
    timer = setTimeout(() => void attempt().then(done), RETRY_MS)
  }

  function schedule(): void {
    if (loading.value) return
    clearTimeout(timer)
    if (!active || paused || interval === null) return
    timer = setTimeout(() => void refresh(), Math.max(0, endedAt + delayAfter(interval, failures) * 1000 - Date.now()))
  }

  return {
    image, loadedAt, loading, failed, refresh,
    // Seconds, null for never.
    setInterval(seconds: number | null): void {
      interval = seconds
      schedule()
    },
    start(): void {
      active = true
      void refresh()
    },
    stop(): void {
      active = false
      clearTimeout(timer)
      running?.abort()
    },
    // Afterwards an image that is too old by then is loaded at once.
    setPaused(value: boolean): void {
      paused = value
      if (!paused) schedule()
      else if (!loading.value) clearTimeout(timer)
    },
  }
}

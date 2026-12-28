import { ref } from 'vue'
import { formatAge } from '@/features/admin/format'
import { exposureText } from '@/features/archive/api'
import type { TaskError, TaskResult } from '@/features/portal/api'

// The latest image of a site: asks its source for the newest one every minute and loads the picture only if it is another one.
// Where the images come from is up to the source: the image module of the site (`moduleImages`), its archive (`archiveImages`), or the
// first of them that has one (`firstOf`).

// `time`: when the exposure began (ms). `details`: filter and exposure time.
export type ImageInfo = { id: string; time: number; title: string; details: string }
export type ImageSource = {
  newest(): Promise<TaskResult<ImageInfo | null>>
  // The picture as an address for an <img>.
  load(id: string): Promise<TaskResult<string>>
}
export type LatestImage = ImageInfo & { url: string }

export const LATEST_INTERVAL_MS = 60_000

// Calibration frames have no object, or one that says nothing (the last target).
const CALIBRATION: Record<string, string> = { bias: 'Bias', dark: 'Dark', skyflat: 'Sky flat' }

// What an image shows: "M51", "Dark", "M51 (focus)". `type` as in pyobs-core's `ImageType`, `name` for an image that has nothing else.
export function imageTitle(type: string, object: string, name: string): string {
  if (Object.hasOwn(CALIBRATION, type)) return CALIBRATION[type]!
  return type && type !== 'object' ? `${object || name} (${type})` : object || name
}

export const imageDetails = (filter: string, exposure: number | null): string => [filter, exposureText(exposure)].filter(Boolean).join(' · ')

// Asks one source after the other until one has an image, the next one also if one gives no access or doesn't answer. Null without
// any source. The ids get the name of their source in front (`archive:123`), so that the picture comes from the same one.
export function firstOf(sources: Record<string, ImageSource | null>): ImageSource | null {
  const all = Object.entries(sources).flatMap(([name, source]) => (source ? [{ name, source }] : []))
  if (!all.length) return null
  return {
    async newest() {
      let problem: TaskError | null = null
      for (const { name, source } of all) {
        const result = await source.newest().catch((): TaskResult<never> => ({ ok: false, error: { kind: 'unavailable' } }))
        if (!result.ok) problem = result.error
        else if (result.value) return { ok: true, value: { ...result.value, id: `${name}:${result.value.id}` } }
      }
      return problem ? { ok: false, error: problem } : { ok: true, value: null }
    },
    async load(id) {
      const source = all.find(({ name }) => name === sourceName(id))?.source
      return source ? source.load(id.slice(id.indexOf(':') + 1)) : { ok: false, error: { kind: 'notFound' } }
    },
  }
}

const sourceName = (id: string): string => (id.includes(':') ? id.slice(0, id.indexOf(':')) : '')

// Whether an image takes the place of the shown one. From another source only if it is newer: when the module fails for a moment, the
// archive has the same image or an older one.
const replaces = (next: ImageInfo, shown: ImageInfo | null): boolean =>
  !shown || (next.id !== shown.id && (sourceName(next.id) === sourceName(shown.id) || next.time > shown.time))

export function createLatestImage(getSource: () => Promise<ImageSource | null>) {
  // Stays when a later attempt fails.
  const image = ref<LatestImage | null>(null)
  const error = ref<TaskError | null>(null)
  const loading = ref(false)
  let active = false
  let paused = false
  let endedAt = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  async function attempt(): Promise<TaskError | null> {
    const source = await getSource()
    if (!source) {
      image.value = null
      return null
    }
    const newest = await source.newest()
    if (!newest.ok) return newest.error
    if (!newest.value) image.value = null
    else if (replaces(newest.value, image.value)) {
      const picture = await source.load(newest.value.id)
      if (!picture.ok) return picture.error
      image.value = { ...newest.value, url: picture.value }
    }
    return null
  }

  async function refresh(): Promise<void> {
    if (!active || loading.value) return
    clearTimeout(timer)
    loading.value = true
    error.value = await attempt().catch((): TaskError => ({ kind: 'unavailable' }))
    loading.value = false
    endedAt = Date.now()
    schedule()
  }

  function schedule(): void {
    clearTimeout(timer)
    if (!active || paused || loading.value) return
    timer = setTimeout(() => void refresh(), Math.max(0, endedAt + LATEST_INTERVAL_MS - Date.now()))
  }

  return {
    image, error, loading, refresh,
    start(): void {
      active = true
      void refresh()
    },
    stop(): void {
      active = false
      clearTimeout(timer)
    },
    // While nobody can see it. Afterwards it asks at once if the last time is too long ago.
    setPaused(value: boolean): void {
      paused = value
      schedule()
    },
  }
}

const DAY_MS = 86_400_000
const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
// "3 min ago", and the date if it is older than a day: with a closed roof the latest image can be from last week.
export const imageAge = (time: number, now: number): string => (now - time < DAY_MS ? formatAge((now - time) / 1000) : `${DATE.format(time)} UTC`)

// Why there is no (newer) image, or null if there is nothing to say: an ended login is said by the page, and who has no access
// to the images doesn't miss them.
export function imageProblem(error: TaskError | null): string | null {
  if (!error || error.kind === 'signedOut' || error.kind === 'noAccess') return null
  return error.kind === 'timeout' ? 'Latest image: no answer in time' : 'Latest image: no answer'
}

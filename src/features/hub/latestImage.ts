import { ref } from 'vue'
import type { TaskError, TaskResult } from '@/features/portal/api'
import { formatAge } from '@/features/admin/format'

// The latest image of a site: asks its source for the newest one every minute and loads the picture only if it is another one.
// Where the images come from is up to the source, today that is only the archive (`archiveImages`).

// `time`: when the exposure began (ms). `details`: filter and exposure time.
export type ImageInfo = { id: string; time: number; title: string; details: string }
export type ImageSource = {
  newest(): Promise<TaskResult<ImageInfo | null>>
  // The picture as an address for an <img>.
  load(id: string): Promise<TaskResult<string>>
}
export type LatestImage = ImageInfo & { url: string }

export const LATEST_INTERVAL_MS = 60_000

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
    else if (newest.value.id !== image.value?.id) {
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

// The observations of a task as the portal lists them (`observations/?task=...`): what is planned and what has been
// done. Parsing, order and formatting only, no Vue and no requests.

export type Observation = {
  id: number
  // The code of its task.
  task: string
  start: number
  end: number
  state: string
  // The name of the target at planning time, if there was one.
  target: string
  priority: number | null
  // Night and number (`20261224-002`), also in the headers of its frames. Null for old ones.
  obsnum: string | null
  // Why it has failed or was aborted, in a few words. Null if the portal doesn't know it.
  failureReason: string | null
  // A link to the archive, only when the portal has one and it is a web address.
  archiveUrl: string | null
}

export type ObservationPage = {
  observations: Observation[]
  count: number
  // The number of rows on this page as sent (also those that were left out), to find the last page.
  size: number
  hasNext: boolean
  hasPrevious: boolean
}

// What the schedule shows and what the history shows, as the portal's own editor splits them.
export const SCHEDULE_STATES = ['pending', 'in_progress']
export const HISTORY_STATES = ['completed', 'aborted', 'failed', 'canceled', 'window_expired']

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

// Only a web address is a link: the archive's answer is not trusted to be one.
export function safeUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}

// What the schedule of a night shows. Always asked for by state: a night has over a thousand canceled ones, each new
// plan cancels the one before.
export const NIGHT_STATES = ['completed', 'in_progress', 'pending', 'failed', 'aborted']

// Only these can have frames in the archive (as in the portal's `api/archive.py`).
export const OBSERVED_STATES = ['completed', 'aborted', 'failed']
export const mayHaveFrames = (o: Observation): boolean => OBSERVED_STATES.includes(o.state)

export function parseObservation(raw: unknown): Observation | null {
  if (!isObject(raw)) return null
  const { id, start, end, state, target, priority } = raw
  if (typeof id !== 'number' || !Number.isInteger(id) || typeof state !== 'string' || !state) return null
  const s = typeof start === 'string' ? Date.parse(start) : NaN
  const e = typeof end === 'string' ? Date.parse(end) : NaN
  if (!Number.isFinite(s) || !Number.isFinite(e)) return null
  return {
    id,
    task: typeof raw.task === 'string' ? raw.task : '',
    start: s,
    end: e,
    state,
    target: isObject(target) && typeof target.name === 'string' ? target.name : '',
    priority: typeof priority === 'number' && Number.isFinite(priority) ? priority : null,
    obsnum: typeof raw.obsnum === 'string' && raw.obsnum ? raw.obsnum : null,
    failureReason: typeof raw.failure_reason === 'string' && raw.failure_reason ? raw.failure_reason : null,
    archiveUrl: safeUrl(raw.archive_url),
  }
}

export function parseObservationPage(raw: unknown): ObservationPage | null {
  if (!isObject(raw) || !Array.isArray(raw.results) || typeof raw.count !== 'number') return null
  const observations = (raw.results as unknown[]).flatMap((r) => {
    const o = parseObservation(r)
    return o ? [o] : []
  })
  return {
    observations,
    count: raw.count,
    size: raw.results.length,
    hasNext: typeof raw.next === 'string' && raw.next !== '',
    hasPrevious: typeof raw.previous === 'string' && raw.previous !== '',
  }
}

// The portal sorts by start, oldest first, and pages that: the newest of a long history are on the last page.
export const lastPage = (count: number, size: number): number => (size > 0 ? Math.max(1, Math.ceil(count / size)) : 1)

export const byStart = (list: Observation[], newestFirst: boolean): Observation[] =>
  [...list].sort((a, b) => (newestFirst ? b.start - a.start : a.start - b.start))

export function formatUtc(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
}

const TONES: Record<string, string> = {
  pending: 'secondary',
  in_progress: 'primary',
  completed: 'success',
  aborted: 'warning',
  canceled: 'danger',
  failed: 'danger',
  window_expired: 'secondary',
}
export const stateTone = (state: string): string => TONES[state] ?? 'secondary'
export const stateLabel = (state: string): string => state.replace(/_/g, ' ')

// What the on-demand frame check says (`observations/<id>/frames/`).
export type Frames = { status: 'ok'; count: number; reduced: boolean } | { status: 'unavailable' }

export function parseFrames(raw: unknown): Frames | null {
  if (!isObject(raw)) return null
  if (raw.status === 'unavailable') return { status: 'unavailable' }
  if (typeof raw.count === 'number' && Number.isFinite(raw.count)) return { status: 'ok', count: raw.count, reduced: raw.reduced === true }
  return null
}

export const framesText = (f: Frames): string =>
  f.status === 'unavailable' ? 'unavailable' : `${f.count} frame${f.count === 1 ? '' : 's'}, ${f.reduced ? 'reduced' : 'raw only'}`

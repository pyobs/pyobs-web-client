import { parseLogLine } from '@/features/admin/logLine'
import type { Master, Night, ReductionSite, Status } from '@/features/reduction/api'

// What is said about a night. Pure functions.

const LABELS: Record<string, string> = {
  PENDING: 'waiting',
  QUEUED: 'queued',
  RUNNING: 'running',
  COMPLETED: 'completed',
  COMPLETED_WITH_ERRORS: 'errors',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
}
const TONES: Record<string, string> = { RUNNING: 'primary', COMPLETED: 'success', COMPLETED_WITH_ERRORS: 'warning', FAILED: 'danger' }
export const statusLabel = (status: Status): string => LABELS[status] ?? status.replace(/_/g, ' ').toLowerCase()
export const statusTone = (status: Status): string => TONES[status] ?? 'secondary'

// It changes by itself, so it is worth reading again.
export const isActive = (status: Status): boolean => status === 'RUNNING' || status === 'QUEUED'

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

export function framesText(night: Night): string {
  const { total, done, failed } = night.frames
  if (night.status === 'RUNNING') return total ? `${done} of ${total} frames` : 'preparing'
  if (night.status === 'PENDING' || night.status === 'QUEUED') return ''
  // Nothing observed, or a camera that delivered nothing: the pipeline can't tell, so neither is claimed.
  if (!total) return night.status === 'FAILED' || night.status === 'CANCELLED' ? '' : 'no frames'
  return done < total ? `${done} of ${total} frames` : plural(done - failed, 'frame')
}

// What went wrong or needs a look, worst first.
export function problems(night: Night): { text: string; tone: 'danger' | 'warning' }[] {
  const out: { text: string; tone: 'danger' | 'warning' }[] = []
  if (night.frames.failed) out.push({ text: plural(night.frames.failed, 'failed frame'), tone: 'danger' })
  // A master that could not be made is only in the log.
  else if (night.status === 'COMPLETED_WITH_ERRORS') out.push({ text: 'errors, see the log', tone: 'danger' })
  if (night.deviating) out.push({ text: `${plural(night.deviating, 'master')} to check`, tone: 'warning' })
  return out
}

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const LONG_DATE = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
// "24 Dec": the evening the night began.
export const nightText = (date: string, long = false): string => (long ? LONG_DATE : DATE).format(Date.parse(`${date}T12:00:00Z`))

// The line on a site's overview.
export type Line = { text: string; tone: 'danger' | 'warning' | 'muted' | 'plain' }
export function overviewLine(site: ReductionSite, night: Night | undefined): Line {
  if (!site.enabled) return { text: 'Reduction: switched off', tone: 'muted' }
  if (!night) return { text: 'Reduction: no nights yet', tone: 'muted' }
  const found = problems(night)
  const usual = night.status === 'COMPLETED' || night.status === 'COMPLETED_WITH_ERRORS'
  const parts = [usual ? '' : statusLabel(night.status), night.status === 'FAILED' ? '' : framesText(night), ...found.map((p) => p.text)].filter(Boolean)
  const tone = night.status === 'FAILED' ? 'danger' : (found[0]?.tone ?? 'plain')
  return { text: `Reduction of ${nightText(night.date)}: ${parts.join(', ')}`, tone }
}

// Deviating masters first, else in the order they were made.
export const byDeviation = (masters: Master[]): Master[] => [...masters.filter((m) => m.deviates), ...masters.filter((m) => !m.deviates)]

// A warning that comes once per frame fills the log: the same one several times in a row is shown once, with how often.
export function foldRepeats(lines: string[]): string[] {
  const out: string[] = []
  let last = ''
  let count = 0
  const close = () => {
    if (count > 1) out.push(`… the same ${count - 1 === 1 ? 'once more' : `${count - 1} more times`}`)
  }
  for (const raw of lines) {
    const line = parseLogLine(raw)
    const same = line.time ? `${line.level} ${line.source} ${line.message}` : ''
    if (same && same === last) {
      count++
      continue
    }
    close()
    out.push(raw)
    last = same
    count = 1
  }
  close()
  return out
}

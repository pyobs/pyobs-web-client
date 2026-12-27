import type { PortalAdapter } from '@/features/portal/adapter'
import { request, type TaskResult } from '@/features/portal/api'
import { sharedService } from '@/utils/sharedService'
import type { SiteInfo } from '@/utils/siteInfo'

// The app API of pyobs-pipeline (`reduction/api.py` there, 2.5.0 or newer). Read-only. See
// specs/plans/2026-12-27-reduction-in-app.md.

export const STATUSES = ['PENDING', 'QUEUED', 'RUNNING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED', 'CANCELLED'] as const
// A status this app doesn't know is shown as it is.
export type Status = (typeof STATUSES)[number] | (string & {})

// One attempt to reduce a night. Lists come as numbers here, see `NightDetails`.
export type Night = {
  id: number
  // The evening the night began, `2026-12-24`, as in the portal's schedule.
  date: string
  status: Status
  started: number | null
  finished: number | null
  // Science frames. `done` includes the failed ones, `total` is 0 until the masters are done.
  frames: { total: number; done: number; failed: number }
  masters: number
  deviating: number
  rejected: number
}
export type ReductionSite = { enabled: boolean; nextRun: number | null }
export type NightPage = { site: ReductionSite; count: number; size: number; nights: Night[] }

export type Master = { type: string; instrument: string; binning: string; filter: string; exposure: number | null; name: string; check: string; deviates: boolean }
export type NightDetails = Night & {
  calibs: Master[]
  rejectedFrames: { name: string; reason: string; action: string }[]
  failedFrames: { name: string; error: string }[]
  attempts: { id: number; status: Status; started: number | null; finished: number | null }[]
}
export type RunLog = { lines: string[]; truncated: boolean }

export const PAGE_SIZE = 30
// The first request after a restart of the pipeline takes several seconds.
const TIMEOUT_MS = 20_000

export type Pipeline = { api: string; site: string }
// The pipeline in the site file. Without the name of the site there it can't be asked.
export function pipelineIn(site: Pick<SiteInfo, 'services'> | undefined, allowed?: (url: string) => boolean): Pipeline | null {
  const service = sharedService(site, 'pipeline', allowed)
  return service?.site ? { api: service.api, site: service.site } : null
}

type Raw = Record<string, unknown>
const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const number = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0)
const objects = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isObject) : [])
function time(value: unknown): number | null {
  const t = Date.parse(text(value))
  return Number.isFinite(t) ? t : null
}

export function parseNight(raw: unknown): Night | null {
  if (!isObject(raw) || !Number.isInteger(raw.id) || !/^\d{4}-\d\d-\d\d$/.test(text(raw.date)) || !text(raw.status)) return null
  const frames = isObject(raw.frames) ? raw.frames : {}
  return {
    id: raw.id as number,
    date: text(raw.date),
    status: text(raw.status),
    started: time(raw.started_at),
    finished: time(raw.finished_at),
    frames: { total: number(frames.total), done: number(frames.done), failed: number(frames.failed) },
    masters: number(raw.masters),
    deviating: number(raw.deviating),
    rejected: number(raw.rejected),
  }
}

export function parseNightPage(raw: unknown): NightPage | null {
  if (!isObject(raw) || !isObject(raw.site) || !Array.isArray(raw.results) || typeof raw.count !== 'number') return null
  return {
    site: { enabled: raw.site.enabled !== false, nextRun: time(raw.site.next_run) },
    count: raw.count,
    size: raw.results.length,
    nights: (raw.results as unknown[]).flatMap((r) => parseNight(r) ?? []),
  }
}

export function parseNightDetails(raw: unknown): NightDetails | null {
  const night = parseNight(raw)
  if (!night || !isObject(raw)) return null
  return {
    ...night,
    calibs: objects(raw.calibs).map((c) => ({
      type: text(c.image_type),
      instrument: text(c.instrument),
      binning: text(c.binning),
      filter: text(c.filter),
      exposure: typeof c.exptime === 'number' ? c.exptime : null,
      name: text(c.filename),
      check: text(c.check),
      deviates: c.deviates === true,
    })),
    rejectedFrames: objects(raw.rejected_frames).map((f) => ({ name: text(f.filename), reason: text(f.reason), action: text(f.action) })),
    failedFrames: objects(raw.failed_frames).map((f) => ({ name: text(f.filename), error: text(f.error) })),
    attempts: objects(raw.attempts).flatMap((a) =>
      Number.isInteger(a.id) ? [{ id: a.id as number, status: text(a.status), started: time(a.started_at), finished: time(a.finished_at) }] : [],
    ),
  }
}

export function parseLog(raw: unknown): RunLog | null {
  if (!isObject(raw) || typeof raw.log !== 'string') return null
  return { lines: raw.log ? raw.log.split('\n') : [], truncated: raw.truncated === true }
}

export function listNights(api: PortalAdapter, site: string, offset = 0, limit = PAGE_SIZE): Promise<TaskResult<NightPage>> {
  return request(api, 'periods/', parseNightPage, { params: { site, limit: String(limit), offset: String(offset) }, timeoutMs: TIMEOUT_MS })
}

export function fetchNight(api: PortalAdapter, id: number): Promise<TaskResult<NightDetails>> {
  return request(api, `periods/${id}/`, parseNightDetails, { timeoutMs: TIMEOUT_MS })
}

export function fetchLog(api: PortalAdapter, id: number, warningsOnly: boolean): Promise<TaskResult<RunLog>> {
  return request(api, `periods/${id}/log/`, parseLog, { params: warningsOnly ? { level: 'warning' } : {}, timeoutMs: TIMEOUT_MS })
}

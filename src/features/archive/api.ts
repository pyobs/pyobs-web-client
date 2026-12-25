import type { PortalAdapter } from '@/features/portal/adapter'
import { request, type TaskResult } from '@/features/portal/api'
import type { Observation } from '@/features/portal/observations'
import type { SiteInfo } from '@/utils/siteInfo'
import { mayReceiveToken } from '@/utils/tokenDestinations'

// The part of pyobs-archive's REST API the app reads (`frames/`). Read-only. See
// specs/plans/2026-12-25-archive-frames-in-app.md.

export type Frame = {
  id: number
  name: string
  instrument: string
  // When the exposure began (ms).
  time: number
  // `object`, `bias`, ...
  type: string
  filter: string
  object: string
  // Seconds.
  exposure: number | null
  binning: string
}
export type FramePage = { frames: Frame[]; count: number; size: number }
export type Header = { key: string; value: string }

// Raw as it came from the camera (RLEVEL 0), or reduced by the pipeline (1). There are no other levels.
export type Level = 'reduced' | 'raw'
export const PAGE_SIZE = 100
const FRAMES_TIMEOUT_MS = 20_000
// The headers are read from the file itself.
const HEADERS_TIMEOUT_MS = 30_000

// The archive in the site file, or null: none, or on a domain that may not get a login token.
export type Archive = { api: string; site?: string }
export function archiveIn(site: Pick<SiteInfo, 'services'> | undefined, allowed: (url: string) => boolean = mayReceiveToken): Archive | null {
  const service = site?.services.find((s) => s.type === 'archive')
  if (!service) return null
  const api = service.api ?? service.url
  return allowed(api) ? { api: api.endsWith('/') ? api : `${api}/`, ...(service.site ? { site: service.site } : {}) } : null
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export function parseFrame(raw: unknown): Frame | null {
  if (!isObject(raw) || typeof raw.id !== 'number' || !Number.isInteger(raw.id)) return null
  // The archive sends UTC, with or without saying so.
  const date = text(raw.DATE_OBS)
  const time = Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(date) ? date : `${date}Z`)
  if (!Number.isFinite(time)) return null
  return {
    id: raw.id,
    name: text(raw.basename),
    instrument: text(raw.INSTRUME),
    time,
    type: text(raw.OBSTYPE),
    filter: text(raw.FILTER),
    object: text(raw.OBJECT),
    exposure: typeof raw.EXPTIME === 'number' && Number.isFinite(raw.EXPTIME) ? raw.EXPTIME : null,
    binning: text(raw.binning),
  }
}

export function parseFramePage(raw: unknown): FramePage | null {
  if (!isObject(raw) || !Array.isArray(raw.results) || typeof raw.count !== 'number') return null
  const frames = (raw.results as unknown[]).flatMap((r) => parseFrame(r) ?? [])
  return { frames, count: raw.count, size: raw.results.length }
}

export function parseHeaders(raw: unknown): Header[] | null {
  if (!isObject(raw) || !Array.isArray(raw.results)) return null
  return (raw.results as unknown[]).flatMap((h) =>
    isObject(h) && typeof h.key === 'string' ? [{ key: h.key, value: h.value === null || h.value === undefined ? '' : String(h.value) }] : [],
  )
}

// Clocks differ a little, and an exposure can begin just before the observation does. The same as in the portal.
const PAD_MS = 5 * 60_000

// Which frames belong to an observation. Its number counts per night and site, so time and site are part of it.
export function framesOf(obs: Pick<Observation, 'start' | 'end' | 'obsnum'>, site?: string): Record<string, string> {
  return {
    start: new Date(obs.start - PAD_MS).toISOString(),
    end: new Date(obs.end + PAD_MS).toISOString(),
    ...(obs.obsnum ? { OBSNUM: obs.obsnum } : {}),
    ...(site ? { SITE: site } : {}),
  }
}

export function listFrames(api: PortalAdapter, filter: Record<string, string>, level: Level, offset = 0): Promise<TaskResult<FramePage>> {
  const params = { ...filter, RLEVEL: level === 'raw' ? '0' : '1', sort: 'DATE_OBS', order: 'asc', offset: String(offset), limit: String(PAGE_SIZE) }
  return request(api, 'frames/', parseFramePage, { params, timeoutMs: FRAMES_TIMEOUT_MS })
}

export function fetchHeaders(api: PortalAdapter, id: number): Promise<TaskResult<Header[]>> {
  return request(api, `frames/${id}/headers/`, parseHeaders, { timeoutMs: HEADERS_TIMEOUT_MS })
}

// "60 s", "0.25 s"
export const exposureText = (seconds: number | null): string => (seconds === null ? '' : `${Number(seconds.toPrecision(4))} s`)

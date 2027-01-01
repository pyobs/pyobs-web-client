import { useKeycloak } from '@/composables/useKeycloak'
import type { RoofStatus } from '@/features/hub/roofApi'
import { keycloakFetch } from '@/utils/keycloakFetch'

// The part of the portal's REST API the hub reads: the running and the next observation, task names,
// and whether the user is a superuser (non-superusers only see public projects and their own, so
// "no observation" can mean "none you can see"). Only the fields used are checked.
// Portal 2.8.16: `api/observations/` (paged, `results`), `api/tasks/<code>/`, `api/me/`.

export const OBSERVATION_STATES = [
  'pending',
  'in_progress',
  'completed',
  'aborted',
  'canceled',
  'failed',
  'window_expired',
] as const
export type ObservationState = (typeof OBSERVATION_STATES)[number]

export type PortalObservation = { id: string; task: string; start: number; end: number; state: ObservationState }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function time(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : null
}

// An entry that doesn't fit (also a state this app doesn't know) is left out, the rest is kept.
export function parseObservations(raw: unknown): PortalObservation[] | null {
  if (!isObject(raw) || !Array.isArray(raw.results)) return null
  const list: PortalObservation[] = []
  for (const entry of raw.results as unknown[]) {
    if (!isObject(entry)) continue
    const { id, task, state } = entry
    const start = time(entry.start)
    const end = time(entry.end)
    if ((typeof id !== 'number' && typeof id !== 'string') || typeof task !== 'string' || !task) continue
    if (start === null || end === null) continue
    if (!(OBSERVATION_STATES as readonly unknown[]).includes(state)) continue
    list.push({ id: String(id), task, start, end, state: state as ObservationState })
  }
  return list
}

export function parseTaskName(raw: unknown): string | null {
  return isObject(raw) && typeof raw.name === 'string' && raw.name ? raw.name : null
}

export function parseIsSuperuser(raw: unknown): boolean | null {
  return isObject(raw) && typeof raw.is_superuser === 'boolean' ? raw.is_superuser : null
}

// `noAccess`: the portal says this account may not use it. It answers 401 for a user outside its
// group (not 403), so a 401 while signed in counts as "no access", not as "signed out".
export type PortalError = 'signedOut' | 'noAccess' | 'unavailable' | 'timeout' | 'server'
export type PortalResult<T> = { ok: true; value: T } | { ok: false; error: PortalError }

export const PORTAL_TIMEOUT_MS = 5_000

function endpoint(api: string, path: string, params: Record<string, string> = {}): string {
  const query = new URLSearchParams(params).toString()
  return `${api}${path}${query ? `?${query}` : ''}`
}

async function get<T>(
  api: string,
  path: string,
  parse: (raw: unknown) => T | null,
  params?: Record<string, string>,
): Promise<PortalResult<T>> {
  let response
  try {
    // No sign-out on a 401: it can mean "not in the portal's group", the login is fine for the rest.
    response = await keycloakFetch(endpoint(api, path, params), { timeoutMs: PORTAL_TIMEOUT_MS, expireOnRejected: false })
  } catch {
    return { ok: false, error: 'unavailable' }
  }
  if (response.timedOut) return { ok: false, error: 'timeout' }
  if (response.status === 401) {
    return { ok: false, error: useKeycloak().status.value === 'signedIn' ? 'noAccess' : 'signedOut' }
  }
  if (response.status === 403) return { ok: false, error: 'noAccess' }
  if (!response.available) return { ok: false, error: 'unavailable' }
  if (response.status < 200 || response.status >= 300) return { ok: false, error: 'server' }
  const value = parse(response.data)
  return value === null ? { ok: false, error: 'unavailable' } : { ok: true, value }
}

export type CurrentAndNext = { current: PortalObservation | null; next: PortalObservation | null }

// An observation may run a little past its planned end, so one still counts as running this long after it.
export const OBSERVATION_GRACE_MS = 30 * 60_000

// Whether an observation is running now: started, and not past its end plus the grace.
export function isRunning(o: { start: number; end: number }, now: number): boolean {
  return o.start <= now && now < o.end + OBSERVATION_GRACE_MS
}

// The portal can keep an observation as `in_progress` for months (it never closed it). Only a running one
// counts; of those, the one that started last.
export function pickCurrent(list: PortalObservation[], now: number): PortalObservation | null {
  let best: PortalObservation | null = null
  for (const o of list) {
    if (!isRunning(o, now)) continue
    if (best === null || o.start > best.start) best = o
  }
  return best
}

// The running observation, and the first pending one starting within the next 24 hours. The portal
// orders by start, so the first pending row is the earliest.
export async function fetchCurrentAndNext(api: string, now: number): Promise<PortalResult<CurrentAndNext>> {
  const [current, next] = await Promise.all([
    get(api, 'observations/', parseObservations, { state: 'in_progress' }),
    get(api, 'observations/', parseObservations, {
      state: 'pending',
      start_after: new Date(now).toISOString(),
      start_before: new Date(now + 24 * 3600_000).toISOString(),
    }),
  ])
  if (!current.ok) return current
  if (!next.ok) return next
  return { ok: true, value: { current: pickCurrent(current.value, now), next: next.value[0] ?? null } }
}

export function fetchTaskName(api: string, code: string): Promise<PortalResult<string>> {
  return get(api, `tasks/${encodeURIComponent(code)}/`, parseTaskName)
}

// What the telescope is doing, for everyone with an account (portal with `api/status/`): also when it is for a project this user may
// not see (`task` null), and the roofs, which otherwise only web-admin knows.
export type PortalRoof = { name: string; state: RoofStatus }
export type TelescopeStatus = { state: 'observing' | 'reserved' | 'idle'; until: number | null; task: { id: string; name: string } | null }
// `roofs` null: the portal can't say whether there are any.
export type PortalStatus = { telescope: TelescopeStatus; roofs: PortalRoof[] | null }

const ROOF_STATES: readonly unknown[] = ['closed', 'open', 'moving', 'error', 'unknown'] satisfies RoofStatus[]

export function parseStatus(raw: unknown): PortalStatus | null {
  if (!isObject(raw) || !isObject(raw.telescope)) return null
  const { state, task } = raw.telescope
  const until = time(raw.telescope.until)
  if (state !== 'idle' && state !== 'observing' && state !== 'reserved') return null
  if (state !== 'idle' && until === null) return null
  const named = isObject(task) && typeof task.id === 'string' && typeof task.name === 'string' ? { id: task.id, name: task.name } : null
  const roofs = Array.isArray(raw.roofs)
    ? raw.roofs.flatMap((r: unknown): PortalRoof[] =>
        isObject(r) && typeof r.name === 'string' ? [{ name: r.name, state: ROOF_STATES.includes(r.state) ? (r.state as RoofStatus) : 'unknown' }] : [],
      )
    : null
  return { telescope: { state, until: state === 'idle' ? null : until, task: named }, roofs }
}

export function fetchStatus(api: string): Promise<PortalResult<PortalStatus>> {
  return get(api, 'status/', parseStatus)
}

export function fetchIsSuperuser(api: string): Promise<PortalResult<boolean>> {
  return get(api, 'me/', parseIsSuperuser)
}

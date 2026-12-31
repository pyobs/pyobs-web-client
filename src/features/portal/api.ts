import type { PortalAdapter } from './adapter'
import { listBody } from './typedList'
import type { ModuleRefs } from './schemaForm'
import { parseRestrictions, type Restrictions } from './restrictions'
import { parseMeritPlot, type MeritPlot } from './meritPlot'
import { parseVisibility, type Visibility } from './visibility'
import type { Site } from './night'
import { byStart, OBSERVED_STATES, parseFrames, parseObservation, parseObservationPage, type Frames, type Observation, type ObservationPage } from './observations'
import { parseReservation, parseReservationPage, type Reservation, type ReservationBody } from './reservations'
import { parseMe, parseProjects, type Me, type ProjectChoice } from './newTask'

// The part of the portal's REST API the task screens use (pyobs-portal `api/`): tasks of a project, one task, a
// change of its simple fields or its target, and a duplicate. Only the fields used are checked, anything that
// doesn't fit is rejected as a whole: a screen that edits a task from half-understood data could write it back
// wrong. See specs/plans/2026-12-10-portal-task-editor-mobile.md.

export const PORTAL_TIMEOUT_MS = 10_000

// A constraint, a merit or a target as the portal sends them: flat, with a `class` and its own fields.
export type PortalObject = { class: string } & Record<string, unknown>

export type PortalTask = {
  // The code, at most 10 characters.
  id: string
  name: string
  project: string
  duration: number
  priority: number
  active: boolean
  // When it was last changed (ms), null if the answer has no time.
  updatedAt: number | null
  script: unknown
  constraints: PortalObject[]
  merits: PortalObject[]
  target: PortalObject | null
  // The body as the portal sent it, so that a duplicate or a write sends back what was read, not what was understood.
  raw: Record<string, unknown>
}

// What the screens may change on a task, nothing else is ever sent by a PATCH.
export type TaskFields = { name?: string; priority?: number; duration?: number; active?: boolean }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPortalObject(value: unknown): value is PortalObject {
  return isObject(value) && typeof value.class === 'string' && value.class !== ''
}

export function parseTask(raw: unknown): PortalTask | null {
  if (!isObject(raw)) return null
  const { id, name, project, duration, priority, active, script, constraints, merits, target } = raw
  if (typeof id !== 'string' || !id || typeof name !== 'string' || typeof project !== 'string' || !project) return null
  if (typeof duration !== 'number' || !Number.isFinite(duration)) return null
  if (typeof priority !== 'number' || !Number.isFinite(priority)) return null
  if (typeof active !== 'boolean' || script === undefined) return null
  if (!Array.isArray(constraints) || !constraints.every(isPortalObject)) return null
  if (!Array.isArray(merits) || !merits.every(isPortalObject)) return null
  if (target !== null && !isPortalObject(target)) return null
  const ms = typeof raw.updated_at === 'string' ? Date.parse(raw.updated_at) : NaN
  return {
    id,
    name,
    project,
    duration,
    priority,
    active,
    updatedAt: Number.isFinite(ms) ? ms : null,
    script,
    constraints,
    merits,
    target,
    raw,
  }
}

// The portal pages its lists (100 a page). A task that doesn't fit is left out, the rest is kept.
export type TaskPage = { tasks: PortalTask[]; more: boolean }

export function parseTaskPage(raw: unknown): TaskPage | null {
  if (!isObject(raw) || !Array.isArray(raw.results)) return null
  const tasks = (raw.results as unknown[]).flatMap((entry) => {
    const task = parseTask(entry)
    return task ? [task] : []
  })
  return { tasks, more: typeof raw.next === 'string' && raw.next !== '' }
}

// Django REST framework's 400: `{field: ["message"]}`, `{non_field_errors: [...]}`, nested for the target, or
// `{detail: "..."}`. Flattened to one list of messages per field ("target.ra" for a nested one).
export function flattenErrors(raw: unknown, prefix = ''): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  const add = (key: string, message: string) => (out[key] ??= []).push(message)
  // The portal sends the code as `id` but names it `code` in its errors (checked against its serializer).
  const walk = (value: unknown, key: string) => {
    if (typeof value === 'string') add(key || 'detail', value)
    else if (Array.isArray(value)) value.forEach((v) => walk(v, key))
    else if (isObject(value)) Object.entries(value).forEach(([k, v]) => walk(v, key ? `${key}.${k}` : k))
  }
  walk(raw, prefix)
  if (out.code) {
    out.id = [...(out.id ?? []), ...out.code]
    delete out.code
  }
  return out
}

export type TaskError =
  | { kind: 'signedOut' }
  // 401 for a user outside the portal's group, or 403 (not a member of the project, a public project, restricted).
  | { kind: 'noAccess'; message: string }
  | { kind: 'notFound' }
  // 400: the portal didn't accept the values, per field.
  | { kind: 'invalid'; fields: Record<string, string[]> }
  // The portal doesn't allow this call (405), e.g. an older portal.
  | { kind: 'unsupported' }
  | { kind: 'unavailable' }
  | { kind: 'timeout' }
  // A write with no answer (timeout, network): it may or may not have been done. Callers reload before trying again.
  | { kind: 'unknown' }
  | { kind: 'server'; status: number }
export type TaskResult<T> = { ok: true; value: T } | { ok: false; error: TaskError }

// Also for the archive (features/archive/api.ts), a Django REST service with the same login.
export async function request<T>(
  api: PortalAdapter,
  path: string,
  parse: (raw: unknown) => T | null,
  options: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown; params?: Record<string, string>; timeoutMs?: number; image?: boolean } = {},
): Promise<TaskResult<T>> {
  const write = options.method !== undefined && options.method !== 'GET'
  let response
  try {
    response = await api.request(path, { ...options, timeoutMs: options.timeoutMs ?? PORTAL_TIMEOUT_MS })
  } catch {
    return { ok: false, error: { kind: 'unavailable' } }
  }
  if (response.timedOut) return { ok: false, error: { kind: write ? 'unknown' : 'timeout' } }
  if (response.status === 401) {
    return api.signedIn()
      ? { ok: false, error: { kind: 'noAccess', message: '' } }
      : { ok: false, error: { kind: 'signedOut' } }
  }
  if (response.status === 403) {
    const detail = flattenErrors(response.data).detail?.[0] ?? ''
    return { ok: false, error: { kind: 'noAccess', message: detail } }
  }
  if (response.status === 404) return { ok: false, error: { kind: 'notFound' } }
  if (response.status === 405) return { ok: false, error: { kind: 'unsupported' } }
  if (response.status === 400) return { ok: false, error: { kind: 'invalid', fields: flattenErrors(response.data) } }
  if (response.status === 0) return { ok: false, error: { kind: write ? 'unknown' : 'unavailable' } }
  // 204 has no body, the answer to a DELETE.
  if (!response.available && response.status !== 204) {
    // Not JSON: for a write that came back 2xx the change may well be done.
    return { ok: false, error: { kind: write && response.status >= 200 && response.status < 300 ? 'unknown' : 'unavailable' } }
  }
  if (response.status < 200 || response.status >= 300) return { ok: false, error: { kind: 'server', status: response.status } }
  const value = parse(response.data)
  // A write whose answer is not understood was probably done: the same "unknown" as for no answer.
  return value === null ? { ok: false, error: { kind: write ? 'unknown' : 'unavailable' } } : { ok: true, value }
}

const task = (id: string) => `tasks/${encodeURIComponent(id)}/`

export function fetchTask(api: PortalAdapter, id: string): Promise<TaskResult<PortalTask>> {
  return request(api, task(id), parseTask)
}

// The active tasks of one project, or of all projects the user may see. `all` adds the inactive ones.
export function listTasks(
  api: PortalAdapter,
  options: { project?: string; all?: boolean; page?: number } = {},
): Promise<TaskResult<TaskPage>> {
  const path = options.project ? `projects/${encodeURIComponent(options.project)}/tasks/` : 'tasks/'
  const params: Record<string, string> = {}
  if (options.all) params.all = 'true'
  if (options.page && options.page > 1) params.page = String(options.page)
  return request(api, path, parseTaskPage, { params })
}

// Only the fields given are sent, so constraints, merits, target and script stay as they are (the portal replaces a
// list only when it is in the body).
export function patchTask(api: PortalAdapter, id: string, fields: TaskFields): Promise<TaskResult<PortalTask>> {
  const body: Record<string, unknown> = {}
  for (const key of ['name', 'priority', 'duration', 'active'] as const) {
    if (fields[key] !== undefined) body[key] = fields[key]
  }
  return request(api, task(id), parseTask, { method: 'PATCH', body })
}

// A new target for the task (the whole object, as `PortalObject`). The portal replaces the target when it is in the body.
// `null` takes the target away.
export async function patchTarget(api: PortalAdapter, id: string, target: PortalObject | null): Promise<TaskResult<PortalTask>> {
  const result = await request(api, task(id), parseTask, { method: 'PATCH', body: { target } })
  // The portal answers a removal with the target it just deleted (its cached relation). The target is saved as gone,
  // so the task we hand back says so, and what shows it (sky image, visibility) goes away with it.
  if (result.ok && target === null) return { ok: true, value: { ...result.value, target: null, raw: { ...result.value.raw, target: null } } }
  return result
}

// What a duplicate sends: the task as the portal sent it, with a new code and name, in the same or another project,
// and inactive (decision 3 of the plan). Read-only fields of the original are dropped.
export function duplicateBody(
  source: PortalTask,
  copy: { id: string; name: string; project?: string; priority?: number; target?: PortalObject | null },
): Record<string, unknown> {
  const body: Record<string, unknown> = { ...source.raw }
  delete body.updated_at
  body.id = copy.id
  body.name = copy.name
  body.project = copy.project ?? source.project
  body.active = false
  if (copy.priority !== undefined) body.priority = copy.priority
  if (copy.target !== undefined) body.target = copy.target
  return body
}

export function duplicateTask(
  api: PortalAdapter,
  source: PortalTask,
  copy: { id: string; name: string; project?: string; priority?: number; target?: PortalObject | null },
): Promise<TaskResult<PortalTask>> {
  const body = duplicateBody(source, copy)
  return request(api, `projects/${encodeURIComponent(String(body.project))}/tasks/`, parseTask, { method: 'POST', body })
}

// The classes of one kind and their fields as the portal describes them (`api/schema/<kind>/`): class name to schema.
// The form reads the schemas it understands; the shape is checked there.
export function parseSchemaMap(raw: unknown): Record<string, Record<string, unknown>> | null {
  if (!isObject(raw)) return null
  const out: Record<string, Record<string, unknown>> = {}
  for (const [name, schema] of Object.entries(raw)) {
    if (isObject(schema)) out[name] = schema
  }
  return out
}
export const parseTargetSchemas = parseSchemaMap

export type SchemaKind = 'targets' | 'constraints' | 'merits' | 'pickers'

export function fetchSchemas(api: PortalAdapter, kind: SchemaKind): Promise<TaskResult<Record<string, Record<string, unknown>>>> {
  return request(api, `schema/${kind}/`, parseSchemaMap)
}

export function fetchTargetSchemas(api: PortalAdapter): Promise<TaskResult<Record<string, Record<string, unknown>>>> {
  return fetchSchemas(api, 'targets')
}

// New constraints or merits for the task. The portal replaces a list that is in the body, so each list that is given
// goes out whole, and a list that is not given is not in the body (and stays as it is). One call writes the lists it
// is given, nothing else.
export function patchLists(
  api: PortalAdapter,
  id: string,
  lists: { constraints?: PortalObject[]; merits?: PortalObject[] },
): Promise<TaskResult<PortalTask>> {
  const body: Record<string, unknown> = {}
  for (const key of ['constraints', 'merits'] as const) {
    const entries = lists[key]
    if (entries === undefined) continue
    const checked = listBody(entries)
    if (!checked) return Promise.resolve({ ok: false, error: { kind: 'invalid', fields: { [key]: ['An entry has no class.'] } } })
    body[key] = checked
  }
  if (Object.keys(body).length === 0) return Promise.resolve({ ok: false, error: { kind: 'invalid', fields: { detail: ['Nothing to save.'] } } })
  return request(api, task(id), parseTask, { method: 'PATCH', body })
}

// The tree of script classes (`api/schema/scripts/`): folders of classes with their schemas, `$polymorphic` and
// `$aliases`. The editor reads what it understands, the shape is checked there.
export function fetchScriptTree(api: PortalAdapter): Promise<TaskResult<Record<string, unknown>>> {
  return request(api, 'schema/scripts/', (raw) => (isObject(raw) ? raw : null))
}

// Which modules exist per interface (`api/schema/modules/`); `available` false means free text for a module name.
export function parseModuleRefs(raw: unknown): ModuleRefs | null {
  if (!isObject(raw) || typeof raw.available !== 'boolean' || !isObject(raw.options)) return null
  const options: Record<string, string[]> = {}
  for (const [name, list] of Object.entries(raw.options)) {
    if (Array.isArray(list)) options[name] = list.filter((m): m is string => typeof m === 'string')
  }
  return { available: raw.available, options }
}

export function fetchModuleRefs(api: PortalAdapter): Promise<TaskResult<ModuleRefs>> {
  return request(api, 'schema/modules/', parseModuleRefs)
}

// A new script for the task (the whole script, the portal replaces it).
export function patchScript(api: PortalAdapter, id: string, script: Record<string, unknown>): Promise<TaskResult<PortalTask>> {
  if (typeof script.class !== 'string' || script.class === '') {
    return Promise.resolve({ ok: false, error: { kind: 'invalid', fields: { script: ['The script has no class.'] } } })
  }
  return request(api, task(id), parseTask, { method: 'PATCH', body: { script } })
}

// The limits of a restricted account (`api/site/`). `null` in the value: the portal sends none, the account is not
// restricted. The portal judges every write either way.
export function fetchRestrictions(api: PortalAdapter): Promise<TaskResult<Restrictions | null>> {
  return request(api, 'site/', (raw) => (isObject(raw) ? { value: parseRestrictions(raw) } : null)).then((r) =>
    r.ok ? { ok: true, value: r.value.value } : r,
  )
}

// The duration the portal estimates for a task (`api/estimate_duration/`, the whole task body: some scripts need the
// merits too). `seconds` is null when the portal says why it can't, in `message`.
export type Estimate = { seconds: number | null; message: string }

export function estimateDuration(api: PortalAdapter, body: Record<string, unknown>): Promise<TaskResult<Estimate>> {
  return request(
    api,
    'estimate_duration/',
    (raw) => {
      if (!isObject(raw)) return null
      if (typeof raw.duration === 'number' && Number.isFinite(raw.duration)) return { seconds: raw.duration, message: '' }
      return typeof raw.error === 'string' ? { seconds: null, message: raw.error } : null
    },
    { method: 'POST', body },
  )
}

// The projects the user may see (one page) and who the user is, for the project selector of a new task.
export function fetchProjects(api: PortalAdapter): Promise<TaskResult<ProjectChoice[]>> {
  return request(api, 'projects/', parseProjects)
}

export function fetchMe(api: PortalAdapter): Promise<TaskResult<Me>> {
  return request(api, 'me/', parseMe)
}

// A task from scratch in the project of the body; the portal answers with the task as stored.
export function createTask(api: PortalAdapter, body: Record<string, unknown>): Promise<TaskResult<PortalTask>> {
  return request(api, `projects/${encodeURIComponent(String(body.project))}/tasks/`, parseTask, { method: 'POST', body })
}

// One page of the observations of a task in the given states (500 to a page, oldest first). `endAfter` (ISO time) leaves
// out the ones that are over, for the schedule.
export function listObservations(
  api: PortalAdapter,
  task: string,
  states: string[],
  options: { page?: number; endAfter?: string } = {},
): Promise<TaskResult<ObservationPage>> {
  const params: Record<string, string> = { task, state: states.join(',') }
  if (options.page && options.page > 1) params.page = String(options.page)
  if (options.endAfter) params.end_after = options.endAfter
  return request(api, 'observations/', parseObservationPage, { params })
}

// All pages of a list, one after the other. The limit is only there to end at all.
async function allPages<T>(read: (page: number) => Promise<TaskResult<{ items: T[]; more: boolean }>>): Promise<TaskResult<T[]>> {
  const items: T[] = []
  for (let page = 1; page <= 50; page++) {
    const result = await read(page)
    if (!result.ok) return result
    items.push(...result.value.items)
    if (!result.value.more) break
  }
  return { ok: true, value: items }
}

// The observations of all tasks between two times (ms), only in the given states.
export function listObservationsBetween(api: PortalAdapter, states: string[], from: number, to: number): Promise<TaskResult<Observation[]>> {
  const params = { state: states.join(','), end_after: new Date(from).toISOString(), start_before: new Date(to).toISOString() }
  const parse = (raw: unknown) => {
    const page = parseObservationPage(raw)
    return page && { items: page.observations, more: page.hasNext }
  }
  return allPages((page) => request(api, 'observations/', parse, { params: page > 1 ? { ...params, page: String(page) } : params }))
}

export function fetchObservation(api: PortalAdapter, id: number): Promise<TaskResult<Observation>> {
  return request(api, `observations/${id}/`, parseObservation)
}

// The newest observations that are over, newest first. The portal only lists from the oldest on, so it is asked for the last
// days, and for more of them if that isn't enough.
export const LAST_DAYS = [7, 60]
export async function lastObservations(api: PortalAdapter, count: number, now: number): Promise<TaskResult<Observation[]>> {
  let result: TaskResult<Observation[]> = { ok: true, value: [] }
  for (const days of LAST_DAYS) {
    result = await listObservationsBetween(api, OBSERVED_STATES, now - days * 86_400_000, now)
    if (!result.ok || result.value.length >= count) break
  }
  return result.ok ? { ok: true, value: byStart(result.value, true).slice(0, count) } : result
}

// Name and project of every task, inactive ones too: they are in the history. Slow, the portal sends whole tasks.
export type TaskName = { id: string; name: string; project: string }
export function fetchTaskNames(api: PortalAdapter): Promise<TaskResult<TaskName[]>> {
  const parse = (raw: unknown) => {
    if (!isObject(raw) || !Array.isArray(raw.results)) return null
    const items = (raw.results as unknown[]).flatMap((t): TaskName[] =>
      isObject(t) && typeof t.id === 'string' && typeof t.project === 'string'
        ? [{ id: t.id, name: typeof t.name === 'string' && t.name ? t.name : t.id, project: t.project }]
        : [],
    )
    return { items, more: typeof raw.next === 'string' && raw.next !== '' }
  }
  return allPages((page) =>
    request(api, 'tasks/', parse, { params: page > 1 ? { all: 'true', page: String(page) } : { all: 'true' }, timeoutMs: TASK_NAMES_TIMEOUT_MS }),
  )
}
const TASK_NAMES_TIMEOUT_MS = 30_000

// Where the telescope is, null in the value if the portal doesn't know.
export function fetchSite(api: PortalAdapter): Promise<TaskResult<{ site: Site }>> {
  return request(api, 'site/', (raw) => {
    if (!isObject(raw)) return null
    const { latitude, longitude } = raw
    const known = typeof latitude === 'number' && typeof longitude === 'number' && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
    return { site: known ? { latitude, longitude } : null }
  })
}

// Cancels a pending observation. The portal answers 409 (a `server` error with status 409) when it is no longer pending.
// A write: no answer is `unknown`, and nothing here sends it again.
export function cancelObservation(api: PortalAdapter, id: number): Promise<TaskResult<Observation>> {
  return request(api, `observations/${id}/cancel/`, parseObservation, { method: 'POST' })
}

// All reservations, past ones too, as the portal has them: by start, the oldest first.
export function listReservations(api: PortalAdapter): Promise<TaskResult<Reservation[]>> {
  return allPages((page) => request(api, 'reservations/', parseReservationPage, { params: page > 1 ? { all: 'true', page: String(page) } : { all: 'true' } }))
}

export function createReservation(api: PortalAdapter, body: ReservationBody): Promise<TaskResult<Reservation>> {
  return request(api, 'reservations/', parseReservation, { method: 'POST', body })
}

// Only the fields given are sent.
export function patchReservation(api: PortalAdapter, id: number, body: ReservationBody): Promise<TaskResult<Reservation>> {
  return request(api, `reservations/${id}/`, parseReservation, { method: 'PATCH', body })
}

export function deleteReservation(api: PortalAdapter, id: number): Promise<TaskResult<true>> {
  return request(api, `reservations/${id}/`, () => true as const, { method: 'DELETE' })
}

// How many frames the archive has for an observation, asked for on demand.
export function fetchFrames(api: PortalAdapter, id: number): Promise<TaskResult<Frames>> {
  return request(api, `observations/${id}/frames/`, parseFrames)
}

// The visibility of a position (degrees) at the portal's site. The portal answers 400 with `{error}` when it has no site
// coordinates or the position is not a number.
export function fetchVisibility(api: PortalAdapter, ra: number, dec: number): Promise<TaskResult<Visibility>> {
  return request(api, 'observability/', parseVisibility, { params: { ra: String(ra), dec: String(dec) } })
}

// The merit plot of a task body (stored or not). The portal evaluates every constraint and merit at 288 times, so it may
// take a while. A POST that only reads: no answer is an error to show, nothing was changed.
export const MERIT_PLOT_TIMEOUT_MS = 60_000
export function fetchMeritPlot(api: PortalAdapter, body: Record<string, unknown>): Promise<TaskResult<MeritPlot>> {
  return request(api, 'merit_plot/', parseMeritPlot, { method: 'POST', body, timeoutMs: MERIT_PLOT_TIMEOUT_MS })
}

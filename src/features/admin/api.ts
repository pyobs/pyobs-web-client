import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { keycloakFetch, type KeycloakRequest, type KeycloakResponse } from '@/utils/keycloakFetch'

// The part of web-admin's API that the app uses (web-admin >= 2.9.0, `api_version` 1), see
// specs/plans/2026-12-08-web-admin-in-app.md. Only the fields used here are checked, so the server
// can add fields freely. Anything that doesn't fit is rejected as a whole: a screen that shows
// half-understood data about a telescope is worse than one that says it can't read the answer.

export const API_VERSION = 1

export type AppInfo = { apiVersion: number; bearer: boolean; features: string[] }
export type AdminHost = { name: string; label: string }
export type AdminMe = { username: string; hosts: AdminHost[] }

export type ModuleStats = { pid?: number; cpuPercent?: number; memoryMb?: number; uptimeSeconds?: number }
export type ModuleRow = {
  name: string
  status: string
  // The XMPP account of the module. None without a `comm`, or if web-admin can't tell.
  commUser: string | null
  stats: ModuleStats | null
  restarting: boolean
  remarks: string
  restartError: string
}
export type ActionResult = { success: boolean; output: string }
// `unreachable`: hosts whose lines are missing in a merged log, or whose search failed.
export type LogPage = { lines: string[]; unreachable: { name: string; error: string }[] }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

export function parseAppInfo(raw: unknown): AppInfo | null {
  if (!isObject(raw) || typeof raw.api_version !== 'number' || typeof raw.bearer !== 'boolean') return null
  const features = Array.isArray(raw.features) ? raw.features.filter((f): f is string => typeof f === 'string') : []
  return { apiVersion: raw.api_version, bearer: raw.bearer, features }
}

export function parseMe(raw: unknown): AdminMe | null {
  if (!isObject(raw) || typeof raw.username !== 'string' || !Array.isArray(raw.hosts)) return null
  const hosts: AdminHost[] = []
  for (const entry of raw.hosts) {
    if (!isObject(entry) || typeof entry.name !== 'string' || !entry.name) return null
    hosts.push({ name: entry.name, label: str(entry.label) || entry.name })
  }
  return { username: raw.username, hosts }
}

function parseStats(raw: unknown): ModuleStats | null {
  if (!isObject(raw)) return null
  return {
    pid: num(raw.pid),
    cpuPercent: num(raw.cpu_percent),
    memoryMb: num(raw.memory_mb),
    uptimeSeconds: num(raw.uptime_seconds),
  }
}

function parseRow(raw: unknown, name?: string): ModuleRow | null {
  if (!isObject(raw)) return null
  const moduleName = name ?? raw.name
  if (typeof moduleName !== 'string' || !moduleName || typeof raw.status !== 'string') return null
  return {
    name: moduleName,
    status: raw.status,
    commUser: str(raw.comm_user) || null,
    stats: parseStats(raw.stats),
    restarting: raw.restarting === true,
    remarks: str(raw.remarks),
    restartError: str(raw.restart_error),
  }
}

export function parseStatuses(raw: unknown): ModuleRow[] | null {
  if (!isObject(raw) || !Array.isArray(raw.modules)) return null
  const rows: ModuleRow[] = []
  for (const entry of raw.modules) {
    const row = parseRow(entry)
    if (!row) return null
    rows.push(row)
  }
  return rows
}

// The status of one module has no name in it, the caller knows it.
export function parseModuleStatus(raw: unknown, name: string): ModuleRow | null {
  return parseRow(raw, name)
}

export function parseActionResult(raw: unknown): ActionResult | null {
  if (!isObject(raw) || typeof raw.success !== 'boolean') return null
  return { success: raw.success, output: str(raw.output) }
}

export function parseLogs(raw: unknown): LogPage | null {
  if (!isObject(raw) || !Array.isArray(raw.lines) || !raw.lines.every((l) => typeof l === 'string')) return null
  const hosts = Array.isArray(raw.unreachable_hosts) ? raw.unreachable_hosts.filter(isObject) : []
  return { lines: raw.lines as string[], unreachable: hosts.map((h) => ({ name: str(h.name), error: str(h.error) })) }
}

// `api` is the service's API root from pyobs.json, e.g. https://admin.example/api/
export function endpoint(api: string, path: string, host?: string, params: Record<string, string> = {}): string {
  const url = new URL(path, api.endsWith('/') ? api : `${api}/`)
  if (host) url.searchParams.set('host', host)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  return url.href
}

export const paths = {
  app: 'app/',
  me: 'app/me/',
  statuses: 'statuses/',
  status: (module: string) => `modules/${encodeURIComponent(module)}/status/`,
  action: (module: string, action: 'start' | 'stop' | 'restart') =>
    `modules/${encodeURIComponent(module)}/${action}/`,
  logs: (module: string) => `modules/${encodeURIComponent(module)}/logs/`,
  allLogs: 'logs/',
}

// The public part, no token: asks whether this is a web-admin the app can talk to.
export async function fetchAppInfo(api: string): Promise<AppInfo | null> {
  const url = endpoint(api, paths.app)
  try {
    let data: unknown
    if (Capacitor.isNativePlatform()) {
      data = (await CapacitorHttp.get({ url, connectTimeout: 4000, readTimeout: 4000 })).data
    } else {
      const res = await fetch(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(4000) })
      data = await res.json()
    }
    return parseAppInfo(data)
  } catch {
    return null
  }
}

export type AdminError =
  | { kind: 'signedOut' }
  | { kind: 'forbidden'; message: string }
  | { kind: 'unavailable' }
  | { kind: 'timeout' }
  | { kind: 'server'; status: number; message: string }

// Every call with a token goes through here, so the screens only see parsed data or a reason.
export async function call<T>(
  url: string,
  parse: (raw: unknown) => T | null,
  request: KeycloakRequest = {},
): Promise<{ ok: true; value: T } | { ok: false; error: AdminError }> {
  let response: KeycloakResponse
  try {
    response = await keycloakFetch(url, request)
  } catch {
    return { ok: false, error: { kind: 'unavailable' } }
  }
  if (response.status === 401) return { ok: false, error: { kind: 'signedOut' } }
  if (response.timedOut) return { ok: false, error: { kind: 'timeout' } }
  if (!response.available) return { ok: false, error: { kind: 'unavailable' } }
  const message = isObject(response.data) ? str(response.data.error) : ''
  if (response.status === 403) return { ok: false, error: { kind: 'forbidden', message } }
  if (response.status < 200 || response.status >= 300) {
    return { ok: false, error: { kind: 'server', status: response.status, message } }
  }
  const value = parse(response.data)
  return value === null ? { ok: false, error: { kind: 'unavailable' } } : { ok: true, value }
}

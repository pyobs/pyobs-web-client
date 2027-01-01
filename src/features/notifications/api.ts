import type { PortalAdapter } from '@/features/portal/adapter'
import { request, type TaskResult } from '@/features/portal/api'

// Notifications from a portal about the user's observations (pyobs-portal `api/notifications.py`): what the user wants to be told,
// and the devices it goes to.

export const EVENTS = ['completed', 'failed', 'aborted', 'started'] as const
export type NotificationEvent = (typeof EVENTS)[number]

export type NotificationProject = { code: string; name: string; muted: boolean }
export type NotificationSettings = {
  // False while the portal has no key to send with.
  available: boolean
  events: Record<NotificationEvent, boolean>
  projects: NotificationProject[]
}
export type SettingsChange = { events?: Partial<Record<NotificationEvent, boolean>>; muted?: string[] }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export function parseSettings(raw: unknown): NotificationSettings | null {
  if (!isObject(raw) || typeof raw.available !== 'boolean' || !isObject(raw.events) || !Array.isArray(raw.projects)) return null
  const given = raw.events
  if (!EVENTS.every((name) => typeof given[name] === 'boolean')) return null
  const projects: NotificationProject[] = []
  for (const entry of raw.projects as unknown[]) {
    // All or nothing: the muted projects are written back as one list.
    if (!isObject(entry) || typeof entry.code !== 'string' || !entry.code || typeof entry.muted !== 'boolean') return null
    projects.push({ code: entry.code, name: typeof entry.name === 'string' && entry.name ? entry.name : entry.code, muted: entry.muted })
  }
  return { available: raw.available, events: Object.fromEntries(EVENTS.map((name) => [name, given[name]])) as NotificationSettings['events'], projects }
}

const SETTINGS = 'notifications/'
const done = () => true as const

export const fetchSettings = (api: PortalAdapter): Promise<TaskResult<NotificationSettings>> => request(api, SETTINGS, parseSettings)

export const changeSettings = (api: PortalAdapter, change: SettingsChange): Promise<TaskResult<NotificationSettings>> =>
  request(api, SETTINGS, parseSettings, { method: 'PATCH', body: change })

// `site` comes back in each message, `siteName` is shown in it (the portal takes 60 characters).
export const registerDevice = (api: PortalAdapter, token: string, site: string, siteName: string): Promise<TaskResult<true>> =>
  request(api, 'push_devices/', done, { method: 'POST', body: { token, site, site_name: siteName.slice(0, 60) } })

export const removeDevice = (api: PortalAdapter, token: string): Promise<TaskResult<true>> =>
  request(api, 'push_devices/remove/', done, { method: 'POST', body: { token } })

// The page a message is about, if it is one from a portal and from a site of this app. What comes with a message is not trusted.
export function pageOfMessage(data: unknown, sites: readonly string[]): string | null {
  if (!isObject(data) || data.type !== 'observation') return null
  const { site, observation } = data
  if (typeof site !== 'string' || !sites.includes(site) || typeof observation !== 'string' || !/^\d{1,15}$/.test(observation)) return null
  return `/portal/${encodeURIComponent(site)}/observations/${observation}/frames`
}

// Where this device is registered for notifications, kept over restarts: whoever signs out, or takes over the device, has to end it.

export type Registration = { user: string; token: string }
type Registry = Record<string, Registration>

const REGISTRY_KEY = 'pyobs_portal_devices'
// A token that a portal may still have for an account that is gone. It has to be replaced, then it is worth nothing.
const STALE_KEY = 'pyobs_push_stale_token'

export function registrations(): Registry {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(REGISTRY_KEY) ?? '{}')
    if (typeof raw !== 'object' || raw === null) return {}
    return Object.fromEntries(
      Object.entries(raw as Record<string, Partial<Registration> | null>).filter(([, r]) => typeof r?.user === 'string' && typeof r.token === 'string'),
    ) as Registry
  } catch {
    return {}
  }
}

export function setRegistration(domain: string, value: Registration | null): void {
  const all = registrations()
  if (value) all[domain] = value
  else delete all[domain]
  localStorage.setItem(REGISTRY_KEY, JSON.stringify(all))
}

export const staleToken = (): string | null => localStorage.getItem(STALE_KEY)

export function setStaleToken(token: string | null): void {
  if (token) localStorage.setItem(STALE_KEY, token)
  else localStorage.removeItem(STALE_KEY)
}

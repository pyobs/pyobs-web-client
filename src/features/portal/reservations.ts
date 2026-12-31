// Reservations of the telescope: time in which it is used without the robot, e.g. for a public night. Times in ms, no Vue.
// They are entered in the time zone of the phone. See specs/plans/2026-12-31-reservations-in-app.md.

export type Reservation = {
  id: number
  start: number
  end: number
  // What the robot keeps free, with the warm-up of the cameras. Calculated by the portal.
  blockedStart: number
  blockedEnd: number
  reason: string
  // The user name, null if the account is gone.
  createdBy: string | null
  camerasUnplugged: boolean
}
// What is sent: only these fields, and for a change only the changed ones.
export type ReservationBody = { start?: string; end?: string; reason?: string; cameras_unplugged?: boolean }

export const TEXT_MAX = 200

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const time = (value: unknown): number => (typeof value === 'string' ? Date.parse(value) : NaN)

export function parseReservation(raw: unknown): Reservation | null {
  if (!isObject(raw) || typeof raw.id !== 'number' || typeof raw.reason !== 'string') return null
  if (typeof raw.cameras_unplugged !== 'boolean') return null
  const [start, end, blockedStart, blockedEnd] = [time(raw.start), time(raw.end), time(raw.blocked_start), time(raw.blocked_end)]
  if (![start, end, blockedStart, blockedEnd].every(Number.isFinite)) return null
  return { id: raw.id, start, end, blockedStart, blockedEnd, reason: raw.reason, camerasUnplugged: raw.cameras_unplugged, createdBy: typeof raw.created_by === 'string' ? raw.created_by : null }
}

// One page. A list with an entry that can't be read is rejected: a missing reservation would look like free time.
export function parseReservationPage(raw: unknown): { items: Reservation[]; more: boolean } | null {
  if (!isObject(raw) || !Array.isArray(raw.results)) return null
  const items = raw.results.map(parseReservation)
  return items.every((r) => r !== null) ? { items, more: typeof raw.next === 'string' && raw.next !== '' } : null
}

export type Phase = 'past' | 'now' | 'warmUp' | 'future'
export function phaseOf(r: Reservation, now: number): Phase {
  if (r.end <= now) return 'past'
  if (r.start <= now) return 'now'
  return r.blockedStart <= now ? 'warmUp' : 'future'
}

// ── Times as text. Without a zone: that of the phone.

const two = (n: number): string => String(n).padStart(2, '0')
const dayText = (t: number, timeZone?: string): string =>
  new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone }).replace(',', '')
export const clockIn = (t: number, timeZone?: string): string =>
  new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone })
export const momentText = (t: number, timeZone?: string): string => `${dayText(t, timeZone)}, ${clockIn(t, timeZone)}`

export function rangeText(start: number, end: number, timeZone?: string): string {
  const sameDay = dayText(start, timeZone) === dayText(end, timeZone)
  return `${momentText(start, timeZone)} to ${sameDay ? clockIn(end, timeZone) : momentText(end, timeZone)}`
}

// The same range in another zone, without the dates if they are the same there.
export function otherRangeText(start: number, end: number, timeZone: string): string {
  const same = dayText(start) === dayText(start, timeZone) && dayText(end) === dayText(end, timeZone)
  return same ? `${clockIn(start, timeZone)} to ${clockIn(end, timeZone)}` : rangeText(start, end, timeZone)
}

// Whether the clock at the telescope shows something else than the phone at that time.
export const differs = (t: number, timeZone: string | undefined): boolean => timeZone !== undefined && momentText(t) !== momentText(t, timeZone)

// ── The form

// The value of an <input type=datetime-local>, in the time zone of the phone.
export function toLocalInput(t: number): string {
  const d = new Date(t)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`
}

// Null for a half-typed one. With the clocks going back an hour exists twice and the first one counts, so an untouched field
// has to keep the time it was made from: `original`.
export function fromLocalInput(text: string, original?: number): number | null {
  if (original !== undefined && text === toLocalInput(original)) return original
  const t = /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(text) ? new Date(text).getTime() : NaN
  return Number.isFinite(t) ? t : null
}

export type Draft = { start: string; end: string; reason: string; camerasUnplugged: boolean }

export const blankDraft = (): Draft => ({ start: '', end: '', reason: '', camerasUnplugged: true })
export const draftOf = (r: Reservation): Draft => ({
  start: toLocalInput(r.start), end: toLocalInput(r.end), reason: r.reason, camerasUnplugged: r.camerasUnplugged,
})

const PROPOSED_MS = 3 * 3_600_000
export function proposedEnd(start: string): string {
  const t = fromLocalInput(start)
  return t === null ? '' : toLocalInput(t + PROPOSED_MS)
}

export type DraftField = 'start' | 'end' | 'reason'
// What can be told without the portal. The rest (the past, overlaps) is its answer.
export function draftErrors(draft: Draft, original?: Reservation): Partial<Record<DraftField, string>> {
  const errors: Partial<Record<DraftField, string>> = {}
  const start = fromLocalInput(draft.start, original?.start)
  const end = fromLocalInput(draft.end, original?.end)
  if (start === null) errors.start = 'Needs a date and a time.'
  if (end === null) errors.end = 'Needs a date and a time.'
  else if (start !== null && end <= start) errors.end = 'Must be after the start.'
  if (!draft.reason.trim()) errors.reason = 'Must not be empty.'
  return errors
}

// Of a draft without errors: everything for a new reservation, otherwise what was changed (nothing: empty).
export function draftBody(draft: Draft, original?: Reservation): ReservationBody {
  const start = fromLocalInput(draft.start, original?.start)!
  const end = fromLocalInput(draft.end, original?.end)!
  const reason = draft.reason.trim()
  return {
    ...(start !== original?.start ? { start: new Date(start).toISOString() } : {}),
    ...(end !== original?.end ? { end: new Date(end).toISOString() } : {}),
    ...(reason !== original?.reason ? { reason } : {}),
    ...(draft.camerasUnplugged !== original?.camerasUnplugged ? { cameras_unplugged: draft.camerasUnplugged } : {}),
  }
}

import type { PortalObject } from './api'
import { NAME_MAX, numberOf, type Change } from './taskForm'

// The target form is made from the schema the portal sends for a target class (`schema/targets/`): a class whose fields
// are all text or numbers can be edited, anything else (a picker, a nested object) stays read only. A new class in
// pyobs-core therefore needs no change here as long as its fields are simple.
//
// Kept free of app state (no router, no fetch) so that the form can be moved out and shared with the web services.

export type TargetField = { key: string; kind: 'text' | 'number'; label: string }

export function shortClass(klass: string): string {
  return klass.split('.').pop() ?? klass
}

export const TARGET_PREFIX = 'pyobs.robotic.scheduler.targets.'

// The class of a picker the way the portal's own editor writes it.
export const pickerClassOf = (type: string): string => `${TARGET_PREFIX}picker.${type.toLowerCase()}.${type}`

// `SiderealTarget` as "Sidereal".
export const targetTypeLabel = (name: string): string => name.replace(/Target$/, '').replace(/([A-Z])/g, ' $1').trim()

// A target of a class that has no values yet: every field is still to be filled in.
export const blankTarget = (type: string): PortalObject => ({ class: `${TARGET_PREFIX}${type}`, name: '' })

// A class whose target holds a picker (the DynamicTarget).
export const hasPicker = (schema: Record<string, unknown> | undefined): boolean => isObject(schema?.properties) && 'picker' in schema.properties

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const SIDEREAL = 'SiderealTarget'

function isAngle(klass: string, key: string): key is 'ra' | 'dec' {
  return shortClass(klass) === SIDEREAL && (key === 'ra' || key === 'dec')
}

// The fields of a class, `name` first, or null if the class has a field the form can't edit.
export function targetFieldsOf(klass: string, schema: Record<string, unknown> | undefined): TargetField[] | null {
  const props = schema?.properties
  if (!isObject(props) || !isObject(props.name) || props.name.type !== 'string') return null
  const fields: TargetField[] = []
  for (const [key, def] of Object.entries(props)) {
    if (!isObject(def)) return null
    const kind = def.type === 'string' ? 'text' : def.type === 'number' || def.type === 'integer' ? 'number' : null
    if (!kind) return null
    const label = isAngle(klass, key) ? (key === 'ra' ? 'RA' : 'Dec') : typeof def.title === 'string' ? def.title : key
    fields.push({ key, kind, label })
  }
  return [...fields.filter((f) => f.key === 'name'), ...fields.filter((f) => f.key !== 'name')]
}

// ---- Angles ----------------------------------------------------------------------------------------------------

const DECIMAL = /^[+-]?(\d+(\.\d*)?|\.\d+)$/
const PART = /^\d+(\.\d+)?$/

// An angle as typed, in degrees: a plain number is degrees (the portal stores RA and Dec like that); "hh:mm:ss"
// ("00 42 44.3", "00h42m44s") is hours for RA, "dd:mm:ss" ("+41 16 09", "41d16m09s") is degrees for Dec. null if it is
// neither or out of range (RA 0 to 360 degrees, Dec -90 to 90).
export function parseAngle(text: string, kind: 'ra' | 'dec'): number | null {
  const plain = text.trim().replace(',', '.')
  if (plain === '') return null
  let degrees: number
  if (DECIMAL.test(plain)) degrees = Number(plain)
  else {
    const sign = plain.startsWith('-') ? -1 : 1
    const body = plain.replace(/^[+-]/, '')
    const parts = body
      .replace(/[hdms°º'"′″:]/gi, ' ')
      .split(/\s+/)
      .filter((p) => p !== '')
    if (parts.length < 2 || parts.length > 3 || !parts.every((p) => PART.test(p))) return null
    // Only the last part may have decimals: "10:30.5:00" is not an angle.
    if (!parts.slice(0, -1).every((p) => /^\d+$/.test(p))) return null
    const [first, minutes, seconds] = parts.map(Number) as [number, number, number | undefined]
    if (minutes >= 60 || (seconds ?? 0) >= 60) return null
    const value = first + minutes / 60 + (seconds ?? 0) / 3600
    if (kind === 'ra') {
      if (sign < 0 || value >= 24) return null
      degrees = value * 15
    } else degrees = sign * value
  }
  if (!Number.isFinite(degrees)) return null
  if (kind === 'ra' ? degrees < 0 || degrees >= 360 : degrees < -90 || degrees > 90) return null
  // 1e-8 degrees is far below what a telescope points to, and hides the float noise of "42/60".
  return Math.round(degrees * 1e8) / 1e8
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0')
}

// Degrees as "hh:mm:ss.ss" (RA) or "+dd:mm:ss.s" (Dec).
export function formatAngle(degrees: number, kind: 'ra' | 'dec'): string {
  if (kind === 'ra') {
    // Hundredths of a second of time: 1 degree is 240 s.
    const total = Math.round((((degrees % 360) + 360) % 360) * 240 * 100) % (86400 * 100)
    const hours = Math.floor(total / 360000)
    const minutes = Math.floor((total % 360000) / 6000)
    const seconds = (total % 6000) / 100
    return `${pad(hours, 2)}:${pad(minutes, 2)}:${seconds.toFixed(2).padStart(5, '0')}`
  }
  // Tenths of an arcsecond.
  const total = Math.round(Math.abs(degrees) * 36000)
  const deg = Math.floor(total / 36000)
  const minutes = Math.floor((total % 36000) / 600)
  const seconds = (total % 600) / 10
  return `${degrees < 0 && total > 0 ? '-' : '+'}${pad(deg, 2)}:${pad(minutes, 2)}:${seconds.toFixed(1).padStart(4, '0')}`
}

// A line under an RA or Dec field that says what was understood, so hours taken for degrees show before saving.
export function angleNote(klass: string, key: string, text: string): string {
  if (!isAngle(klass, key)) return ''
  const degrees = parseAngle(text, key)
  return degrees === null ? '' : `${degrees}° = ${formatAngle(degrees, key)}`
}

// ---- The draft ---------------------------------------------------------------------------------------------------

// The values as typed (text), keyed by field. RA and Dec of a sidereal target start out as "hh:mm:ss.ss" and
// "+dd:mm:ss.s" (the stored degrees have float noise and are hard to read); an angle left alone is not re-read from that
// text, see `changedTarget`.
export type TargetDraft = Record<string, string>

export function targetDraftOf(target: PortalObject, fields: TargetField[]): TargetDraft {
  const draft: TargetDraft = {}
  for (const f of fields) {
    const value = target[f.key]
    if (typeof value === 'number' && isAngle(target.class, f.key)) draft[f.key] = formatAngle(value, f.key)
    else draft[f.key] = typeof value === 'string' ? value : typeof value === 'number' ? String(value) : ''
  }
  return draft
}

export const ANGLE_HINT = 'Degrees (10.68) or with colons (00:42:44).'

// What is wrong with the draft, per field (the portal checks again).
export function targetErrors(klass: string, fields: TargetField[], draft: TargetDraft): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const f of fields) {
    const text = draft[f.key] ?? ''
    if (f.key === 'name') {
      const name = text.trim()
      if (!name) errors.name = 'A name is needed.'
      else if (name.length > NAME_MAX) errors.name = `At most ${NAME_MAX} characters.`
    } else if (f.kind === 'text') {
      if (text.trim() === '') errors[f.key] = 'A value is needed.'
    } else if (isAngle(klass, f.key)) {
      if (parseAngle(text, f.key) === null) {
        errors[f.key] =
          f.key === 'ra'
            ? `RA from 0 to 360 degrees or 0 to 24 hours. ${ANGLE_HINT}`
            : `Dec from -90 to 90 degrees. ${ANGLE_HINT}`
      }
    } else if (numberOf(text) === null) errors[f.key] = 'A number is needed.'
  }
  return errors
}

// The whole target to send, or null if nothing changed. The portal replaces the target, so fields the form doesn't know
// stay as they were read, and a field left alone keeps its exact value (not re-read from text).
// `all`: a target that is new, every field is sent, also one that is still blank (which `targetErrors` stops).
export function changedTarget(target: PortalObject, fields: TargetField[], draft: TargetDraft, all = false): PortalObject | null {
  const original = targetDraftOf(target, fields)
  const next: PortalObject = { ...target }
  let changed = false
  for (const f of fields) {
    const text = draft[f.key] ?? ''
    if (text === original[f.key] && !all) continue
    const value = f.kind === 'text' ? text.trim() : isAngle(target.class, f.key) ? parseAngle(text, f.key) : numberOf(text)
    if (value === null || (value === target[f.key] && !all)) continue
    next[f.key] = value
    changed = true
  }
  return changed ? next : null
}

// What differs between the target as read and the one to send, written as the form shows it. An angle changed by less
// than the sexagesimal text can show is written in degrees, so that the line doesn't read "x → x".
export function describeTargetChanges(target: PortalObject, next: PortalObject, fields: TargetField[]): Change[] {
  const before = targetDraftOf(target, fields)
  const after = targetDraftOf(next, fields)
  return fields
    .filter((f) => target[f.key] !== next[f.key])
    .map((f) => {
      const same = before[f.key] === after[f.key]
      return {
        label: f.label,
        from: same ? String(target[f.key]) : (before[f.key] ?? ''),
        to: same ? String(next[f.key]) : (after[f.key] ?? ''),
      }
    })
}

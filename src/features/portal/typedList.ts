import type { PortalObject } from './api'
import { makeContext, normalize, prettyLabel, resolveSchema, type Schema } from './schemaForm'
import type { Change } from './taskForm'

// The constraints and merits of a task: lists of flat objects `{class, ...fields}`, one form per type (the portal's
// editor allows each type once). The schemas come from `api/schema/constraints/` and `api/schema/merits/`, keyed by
// the short type name. The portal stores the fields as they are sent and checks nothing of their shape, so what goes
// out must be what the form made of the schema (`normalize`).

export const CONSTRAINT_PREFIX = 'pyobs.robotic.scheduler.constraints.'
export const MERIT_PREFIX = 'pyobs.robotic.scheduler.merits.'

// Fields of the pyobs-core models that are set while scheduling, not by a person (as in the portal's editor).
export const RUNTIME_FIELDS = ['cost', 'target_dependent', 'exptime_done']
// What the form never shows and never changes.
// A copy of data from the portal (plain JSON). `structuredClone` can't copy Vue's reactive proxies.
export const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

export const LIST_IGNORED = ['class', ...RUNTIME_FIELDS]

export type TypedSchemas = Record<string, Schema>

export function typeOfClass(klass: string, prefix: string): string {
  return klass.startsWith(prefix) ? klass.slice(prefix.length) : (klass.split('.').pop() ?? klass)
}

const contextOf = (schema: Schema) => makeContext(schema.$defs as never, { ignored: new Set(LIST_IGNORED) })

// The entry as the form hands it back untouched: every field present, a nullable one unset. An entry of a type the
// portal gave no schema for stays exactly as it is.
export function normalizeEntry(entry: PortalObject, schemas: TypedSchemas, prefix: string): PortalObject {
  const schema = schemas[typeOfClass(entry.class, prefix)]
  if (!schema) return cloneJson(entry)
  const value = normalize(schema, contextOf(schema), entry) as Record<string, unknown>
  return { ...value, class: entry.class } as PortalObject
}

export function normalizeList(entries: PortalObject[], schemas: TypedSchemas, prefix: string): PortalObject[] {
  return entries.map((entry) => normalizeEntry(entry, schemas, prefix))
}

// The types still free to add, sorted.
export function availableTypes(schemas: TypedSchemas, entries: PortalObject[], prefix: string): string[] {
  const used = new Set(entries.map((e) => typeOfClass(e.class, prefix)))
  return Object.keys(schemas)
    .filter((name) => !used.has(name))
    .sort()
}

export function addEntry(entries: PortalObject[], type: string, schemas: TypedSchemas, prefix: string): PortalObject[] {
  if (!schemas[type]) return entries
  return [...entries, normalizeEntry({ class: prefix + type }, schemas, prefix)]
}

export const removeEntry = (entries: PortalObject[], index: number): PortalObject[] => entries.filter((_, i) => i !== index)

// Key order doesn't matter, the number 1 and 1.0 are the same.
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>
    return `{${Object.keys(record)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(record[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'undefined'
}

export const sameList = (a: PortalObject[], b: PortalObject[]): boolean => canonical(a) === canonical(b)

// What a list body is made of: a copy of the entries (no reactive proxies, nothing shared with the form), or null if an
// entry is not an object with a class. The whole list or nothing: the portal replaces the list it gets.
export function listBody(entries: PortalObject[]): PortalObject[] | null {
  if (!Array.isArray(entries)) return null
  if (!entries.every((e) => typeof e === 'object' && e !== null && typeof e.class === 'string' && e.class !== '')) return null
  return cloneJson(entries)
}

export function show(value: unknown): string {
  if (value === undefined) return 'not set'
  if (value === null) return 'none'
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
  return text.length > 80 ? `${text.slice(0, 77)}...` : text
}

// One line per added or removed type and per changed field, for the confirmation.
export function describeListChanges(before: PortalObject[], after: PortalObject[], schemas: TypedSchemas, prefix: string): Change[] {
  const byClass = (list: PortalObject[]) => {
    const map = new Map<string, PortalObject[]>()
    for (const e of list) map.set(e.class, [...(map.get(e.class) ?? []), e])
    return map
  }
  const was = byClass(before)
  const now = byClass(after)
  const changes: Change[] = []
  for (const klass of new Set([...was.keys(), ...now.keys()])) {
    const type = typeOfClass(klass, prefix)
    const old = was.get(klass) ?? []
    const next = now.get(klass) ?? []
    for (let i = 0; i < Math.max(old.length, next.length); i++) {
      const a = old[i]
      const b = next[i]
      if (!a) changes.push({ label: type, from: 'not there', to: 'added' })
      else if (!b) changes.push({ label: type, from: 'there', to: 'removed' })
      else {
        const properties = (schemas[type]?.properties ?? {}) as Record<string, Schema>
        for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
          if (key === 'class' || RUNTIME_FIELDS.includes(key) || canonical(a[key]) === canonical(b[key])) continue
          const field = properties[key] ? prettyLabel(key, resolveSchema(properties[key], (schemas[type]?.$defs ?? {}) as never)) : key
          changes.push({ label: `${type}: ${field}`, from: show(a[key]), to: show(b[key]) })
        }
      }
    }
  }
  return changes
}

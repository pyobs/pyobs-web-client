import type { PortalObject } from './api'
import { cloneJson, typeOfClass } from './typedList'
import type { Schema } from './schemaForm'

// Restricted accounts of the portal (`api/restrictions.py`): the portal checks every write and says no. What is here
// only shows the limits up front, as the portal's own editor does: bounded inputs, global constraints that can't be
// removed, a limit for the priority. No Vue in here.

// The `restrictions` block of `api/site/`; the portal sends none for an unrestricted account.
export type Restrictions = { globalConstraints: PortalObject[]; maxMerit: number; maxPriority: number }

const STRICTER = 'x-pyobs-stricter'
const MERIT_FACTOR = 'x-pyobs-merit-factor'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export function parseRestrictions(raw: unknown): Restrictions | null {
  if (!isObject(raw) || !isObject(raw.restrictions)) return null
  const { global_constraints, max_merit, max_priority } = raw.restrictions
  if (!Array.isArray(global_constraints) || typeof max_merit !== 'number' || typeof max_priority !== 'number') return null
  const globals = global_constraints.filter((c): c is PortalObject => isObject(c) && typeof c.class === 'string' && c.class !== '')
  return { globalConstraints: globals, maxMerit: max_merit, maxPriority: max_priority }
}

// `{field: ['min' | 'max', value]}` per type: a field the schema marks as stricter when lower is a maximum, when higher
// a minimum. A field missing in the global takes the schema's default, like the portal does.
export type Bounds = Record<string, Record<string, ['min' | 'max', number]>>

export function constraintBounds(globals: PortalObject[], schemas: Record<string, Schema>, prefix: string): Bounds {
  const bounds: Bounds = {}
  for (const glob of globals) {
    const type = typeOfClass(glob.class, prefix)
    const properties = isObject(schemas[type]?.properties) ? (schemas[type]!.properties as Record<string, Schema>) : {}
    for (const [field, property] of Object.entries(properties)) {
      const direction = property[STRICTER]
      if (direction !== 'lower' && direction !== 'higher') continue
      const kind = direction === 'lower' ? 'max' : 'min'
      const value = field in glob ? glob[field] : property.default
      if (typeof value !== 'number') continue
      const fields = (bounds[type] ??= {})
      const previous = fields[field]
      // Two globals of one type: the stricter bound.
      fields[field] = previous ? [kind, kind === 'max' ? Math.min(previous[1], value) : Math.max(previous[1], value)] : [kind, value]
    }
  }
  return bounds
}

// Every field marked as a merit factor is capped.
export function meritBounds(schemas: Record<string, Schema>, maxMerit: number): Bounds {
  const bounds: Bounds = {}
  for (const [type, schema] of Object.entries(schemas)) {
    for (const [field, property] of Object.entries(isObject(schema.properties) ? (schema.properties as Record<string, Schema>) : {})) {
      if (property[MERIT_FACTOR]) (bounds[type] ??= {})[field] = ['max', maxMerit]
    }
  }
  return bounds
}

// A copy of a schema with `minimum` / `maximum` tightened (never loosened).
export function boundSchema(schema: Schema, fields: Record<string, ['min' | 'max', number]> | undefined): Schema {
  if (!fields) return schema
  const copy = cloneJson(schema) as Schema
  const properties = isObject(copy.properties) ? (copy.properties as Record<string, Schema>) : {}
  const apply = (node: Schema, kind: 'min' | 'max', value: number): void => {
    const key = kind === 'max' ? 'maximum' : 'minimum'
    const old = node[key]
    node[key] = typeof old !== 'number' ? value : kind === 'max' ? Math.min(old, value) : Math.max(old, value)
  }
  for (const [field, [kind, value]] of Object.entries(fields)) {
    const node = properties[field]
    if (!node) continue
    if (Array.isArray(node.anyOf)) (node.anyOf as Schema[]).filter((b) => b.type !== 'null').forEach((b) => apply(b, kind, value))
    else apply(node, kind, value)
  }
  return copy
}

// Every global constraint whose type is not in the list is added (a copy); the types of all of them can't be removed.
export function mergeGlobals(entries: PortalObject[], globals: PortalObject[], prefix: string): { entries: PortalObject[]; added: string[]; locked: string[] } {
  const result = entries.map((e) => cloneJson(e))
  const present = new Set(result.map((e) => typeOfClass(e.class, prefix)))
  const added: string[] = []
  const locked: string[] = []
  for (const glob of globals) {
    const type = typeOfClass(glob.class, prefix)
    if (!locked.includes(type)) locked.push(type)
    if (!present.has(type)) {
      result.push(cloneJson(glob))
      present.add(type)
      added.push(type)
    }
  }
  return { entries: result, added, locked }
}

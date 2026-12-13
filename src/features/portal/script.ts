import { dump, load } from 'js-yaml'
import type { PortalAdapter } from './adapter'
import { canonical, cloneJson, show } from './typedList'
import {
  POLYMORPHIC_SCALAR,
  classify,
  contextOfCandidate,
  errorKey,
  makeContext,
  normalize,
  polymorphicMode,
  prettyLabel,
  resolvePolymorphicCandidates,
  resolveSchema,
  type FormContext,
  type ModuleRefs,
  type Schema,
} from './schemaForm'
import type { Change } from './taskForm'

// The script of a task: the tree of script classes the portal knows, what a task's script is as a form, what the
// portal's `validate_script/` says about it and where on the form that goes. No Vue in here, like `schemaForm.ts`.

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const asObject = (value: unknown): Record<string, unknown> => (isObject(value) ? value : {})
const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

export type ScriptTree = Record<string, unknown>

export type ScriptLeaf = {
  // The full class name, `pyobs.robotic.scripts.imaging.ImagingScript`.
  class: string
  name: string
  // Where it is in the tree, `imaging/imaging/ImagingScript`.
  path: string
  description: string
  schema: Schema
}

const isLeaf = (value: unknown): value is { class: string; schema: Schema } =>
  isObject(value) && typeof value.class === 'string' && isObject(value.schema)

// Every script class of the tree (a node is a set of classes when all of its values are classes, as in the portal).
export function scriptLeaves(tree: ScriptTree): ScriptLeaf[] {
  const out: ScriptLeaf[] = []
  const walk = (node: Record<string, unknown>, prefix: string): void => {
    for (const [name, value] of Object.entries(node)) {
      if (name === '$polymorphic' || name === '$aliases' || !isObject(value)) continue
      const entries = Object.entries(value)
      if (entries.length > 0 && entries.every(([, v]) => isLeaf(v))) {
        for (const [className, leaf] of entries as [string, { class: string; schema: Schema }][]) {
          out.push({
            class: leaf.class,
            name: className,
            path: `${prefix}${name}/${className}`,
            description: typeof leaf.schema.description === 'string' ? leaf.schema.description : '',
            schema: leaf.schema,
          })
        }
      } else walk(value, `${prefix}${name}/`)
    }
  }
  walk(tree, '')
  return out
}

export function filterLeaves(leaves: ScriptLeaf[], query: string): ScriptLeaf[] {
  const q = query.trim().toLowerCase()
  return q ? leaves.filter((l) => l.path.toLowerCase().includes(q)) : leaves
}

// The picker's groups: the folder of a class in the tree.
export function groupLeaves(leaves: ScriptLeaf[]): { label: string; leaves: ScriptLeaf[] }[] {
  const groups = new Map<string, ScriptLeaf[]>()
  for (const leaf of leaves) {
    const label = leaf.path.split('/').slice(0, -1).join(' / ')
    groups.set(label, [...(groups.get(label) ?? []), leaf])
  }
  return [...groups].map(([label, list]) => ({ label, leaves: list }))
}

// A stored class may be a package's short re-exported path; `$aliases` of the tree knows the real one.
function aliasesOf(tree: ScriptTree): Record<string, string> {
  const raw = asObject(tree.$aliases)
  return Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === 'string'))
}

// A copy with the `class` of every node (nested scripts and providers too) in its real form.
export function canonicalizeClasses(tree: ScriptTree, value: unknown): unknown {
  const aliases = aliasesOf(tree)
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk)
    if (!isObject(node)) return node
    const copy: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(node)) {
      copy[k] = k === 'class' && typeof v === 'string' && Object.hasOwn(aliases, v) ? aliases[v] : walk(v)
    }
    return copy
  }
  return walk(value)
}

export type ScriptEnvironment = { tree: ScriptTree; moduleRefs?: ModuleRefs }

// The form context of a script class: the fields come from its schema, `class` is the picker's business.
export function scriptContext(env: ScriptEnvironment, leaf: ScriptLeaf, errors?: Record<string, string[]>): FormContext {
  return makeContext((leaf.schema.$defs as Record<string, Schema> | undefined) ?? {}, {
    polymorphic: resolvePolymorphicCandidates(env.tree),
    moduleRefs: env.moduleRefs,
    ignored: new Set(['class']),
    errors,
  })
}

export type ScriptValue = { class: string } & Record<string, unknown>

export type ScriptState =
  // No script yet: the picker.
  | { kind: 'empty' }
  // A class the tree knows, with its fields as the form shows them (defaults filled in).
  | { kind: 'form'; leaf: ScriptLeaf; value: ScriptValue }
  // What the form can't take (no class, a class no package here has): kept as text, never dropped.
  | { kind: 'raw'; reason: string; value: unknown }

export function scriptState(env: ScriptEnvironment, script: unknown): ScriptState {
  if (script === null || script === undefined || (isObject(script) && Object.keys(script).length === 0)) return { kind: 'empty' }
  if (!isObject(script)) return { kind: 'raw', reason: 'This script is not an object.', value: script }
  const data = canonicalizeClasses(env.tree, script) as Record<string, unknown>
  const leaves = scriptLeaves(env.tree)
  const klass = typeof data.class === 'string' ? data.class : ''
  if (!klass) return { kind: 'raw', reason: 'This script has no class.', value: script }
  const leaf = leaves.find((l) => l.class === klass)
  if (!leaf) return { kind: 'raw', reason: `This portal does not know the script class ${klass}.`, value: script }
  const { class: _class, ...rest } = data
  const fields = normalize({ ...leaf.schema, type: leaf.schema.type ?? 'object' }, scriptContext(env, leaf), rest)
  return { kind: 'form', leaf, value: { class: leaf.class, ...asObject(fields) } }
}

// A new script of a class, with the defaults of its fields.
export function newScript(env: ScriptEnvironment, leaf: ScriptLeaf): ScriptValue {
  const fields = normalize({ ...leaf.schema, type: leaf.schema.type ?? 'object' }, scriptContext(env, leaf), {})
  return { class: leaf.class, ...asObject(fields) }
}

export const sameScript = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b)

// ── validate_script/ ───────────────────────────────────────────────────────────────────────────────────────────────

export type ScriptError = { loc: string[]; msg: string }

export type Validation =
  | { state: 'valid' }
  | { state: 'invalid'; error: string; errors: ScriptError[] }
  // The portal didn't say (no answer, an older portal): nothing is blocked.
  | { state: 'unknown' }

export function parseValidation(raw: unknown): Validation {
  if (!isObject(raw)) return { state: 'unknown' }
  if (raw.valid === true) return { state: 'valid' }
  if (raw.valid !== false) return { state: 'unknown' }
  const errors = asList(raw.errors)
    .filter(isObject)
    .filter((e) => typeof e.msg === 'string')
    .map((e) => ({ loc: asList(e.loc).map(String), msg: String(e.msg) }))
  return { state: 'invalid', error: typeof raw.error === 'string' ? raw.error : 'The script is not valid.', errors }
}

export async function validateScript(api: PortalAdapter, script: unknown): Promise<Validation> {
  const response = await api.request('validate_script/', { method: 'POST', body: script })
  return response.available && response.status === 200 ? parseValidation(response.data) : { state: 'unknown' }
}

// ── where an error goes on the form ────────────────────────────────────────────────────────────────────────────────

// The paths that get a row of their own on the form for this value: what `SchemaField` renders, followed the same way
// (an object lists its fields, a list its items, a polymorphic field the form of the chosen class). A map has none
// inside, an error below a map goes to the map's own row.
export function rowPaths(schema: Schema, ctx: FormContext, value: unknown, path: string[] = [], out: Set<string> = new Set()): Set<string> {
  const control = classify(resolveSchema(schema, ctx.defs), ctx, value)
  if (control.kind === 'object') {
    const properties = asObject(control.schema.properties)
    for (const [name, field] of Object.entries(properties)) {
      if (ctx.ignored.has(name)) continue
      const next = [...path, name]
      out.add(errorKey(next))
      rowPaths(asObject(field), ctx, asObject(value)[name], next, out)
    }
  } else if (control.kind === 'optional') {
    if (value !== null && value !== undefined) rowPaths(control.branch, ctx, value, path, out)
  } else if (control.kind === 'tuple') {
    control.items.forEach((item, i) => rowPaths(item, ctx, asList(value)[i], [...path, String(i)], out))
  } else if (control.kind === 'array') {
    asList(value).forEach((item, i) => rowPaths(control.item, ctx, item, [...path, String(i)], out))
  } else if (control.kind === 'polymorphic') {
    const mode = polymorphicMode(control, value)
    const candidate = control.candidates.find((c) => c.class === mode)
    if (mode === POLYMORPHIC_SCALAR && control.scalar) rowPaths(control.scalar, ctx, value, path, out)
    else if (candidate) rowPaths({ ...candidate.schema, type: 'object' }, contextOfCandidate(candidate, ctx), value, path, out)
  }
  return out
}

// Each error goes to the deepest row on its path (an error on `window.0` of a field the form shows as one row goes
// to that row); what has no row is listed apart, never dropped.
export function placeErrors(errors: ScriptError[], rows: ReadonlySet<string>): { placed: Record<string, string[]>; unplaced: ScriptError[] } {
  const placed: Record<string, string[]> = {}
  const unplaced: ScriptError[] = []
  for (const error of errors) {
    let key: string | null = null
    for (let n = error.loc.length; n > 0 && key === null; n--) {
      const candidate = errorKey(error.loc.slice(0, n))
      if (rows.has(candidate)) key = candidate
    }
    if (key === null) unplaced.push(error)
    else placed[key] = [...(placed[key] ?? []), error.msg]
  }
  return { placed, unplaced }
}

const labelOfPath = (path: readonly string[]): string =>
  path.map((part) => (/^\d+$/.test(part) ? `item ${Number(part) + 1}` : prettyLabel(part))).join(' → ')

export const formatLoc = (loc: readonly string[]): string => labelOfPath(loc) || 'Script'

// ── what a save changes ────────────────────────────────────────────────────────────────────────────────────────────

// One line per changed value, down to the leaf (a list of another length is one line).
export function describeScriptChanges(before: unknown, after: unknown): Change[] {
  const out: Change[] = []
  const walk = (a: unknown, b: unknown, path: string[]): void => {
    if (canonical(a) === canonical(b)) return
    if (isObject(a) && isObject(b)) {
      for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) walk(a[key], b[key], [...path, key])
      return
    }
    if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
      a.forEach((item, i) => walk(item, b[i], [...path, String(i)]))
      return
    }
    out.push({ label: path.length === 1 && path[0] === 'class' ? 'Type' : labelOfPath(path) || 'Script', from: show(a), to: show(b) })
  }
  walk(before ?? {}, after ?? {}, [])
  return out
}

// ── YAML ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export const dumpYaml = (value: unknown): string => dump(cloneJson(value), { lineWidth: 100, noRefs: true })

export function parseYaml(text: string): { ok: true; value: unknown } | { ok: false; message: string } {
  // js-yaml 5 refuses an empty document, an empty text is an empty script here.
  if (!text.trim()) return { ok: true, value: {} }
  try {
    return { ok: true, value: load(text) ?? {} }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message.split('\n')[0] ?? 'Not valid YAML.' : 'Not valid YAML.' }
  }
}

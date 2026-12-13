// JSON schema to form model, without Vue. Counterpart of pyobs-portal's `schemaform.js` (which builds DOM and keeps the
// state in its inputs): here the state is the plain value, and these functions say what a node is (`classify`) and
// what its value is before the user touched it (`normalize`). A component renders `classify`'s answer and edits the
// value. The schemas come from `api/schema/{constraints,merits,targets,scripts}/` (pydantic's `model_json_schema()`).

export type Schema = Record<string, unknown>
export type Defs = Record<string, Schema>

// `{base: [{class, title, schema, path?}]}`, the flattened `$polymorphic` registry (see `resolvePolymorphicCandidates`).
export type Candidate = { class: string; title: string; schema: Schema; path?: string }
export type PolymorphicMap = Record<string, Candidate[]>
// `/api/schema/modules/`: `available` is false when the portal can't tell which modules exist (free text then).
export type ModuleRefs = { available: boolean; options: Record<string, string[]> }

export type FormContext = {
  defs: Defs
  // Fields never rendered and never changed (the portal ignores `class` of a target this way).
  ignored: ReadonlySet<string>
  polymorphic: PolymorphicMap
  moduleRefs: ModuleRefs
  // What the portal found wrong, by `errorKey` of the path of a field (see `features/portal/script.ts`).
  errors?: Record<string, string[]>
}

// A path of a field as the key the form looks its messages up by.
export const errorKey = (path: readonly (string | number)[]): string => JSON.stringify(path.map(String))

export function makeContext(defs?: Defs, options: Partial<Omit<FormContext, 'defs'>> = {}): FormContext {
  return {
    defs: defs ?? {},
    ignored: options.ignored ?? new Set(),
    polymorphic: options.polymorphic ?? {},
    moduleRefs: options.moduleRefs ?? { available: false, options: {} },
    errors: options.errors,
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const asSchema = (value: unknown): Schema => (isObject(value) ? value : {})
const asList = (value: unknown): Schema[] => (Array.isArray(value) ? value.map(asSchema) : [])

// A `$ref` (siblings such as a title override the target's), or a single `allOf`.
export function resolveSchema(schema: Schema | undefined, defs: Defs): Schema {
  if (!schema) return {}
  if (typeof schema.$ref === 'string') {
    const base = defs[schema.$ref.split('/').pop() ?? ''] ?? {}
    const merged = { ...base, ...schema }
    delete merged.$ref
    return merged
  }
  const allOf = asList(schema.allOf)
  if (allOf.length === 1) {
    const { allOf: _dropped, ...rest } = schema
    return resolveSchema({ ...allOf[0], ...rest }, defs)
  }
  return schema
}

const LABEL_OVERRIDES: Record<string, string> = { ra: 'RA' }

export function prettyLabel(name: string, schema?: Schema): string {
  const override = LABEL_OVERRIDES[name]
  if (override) return override
  if (typeof schema?.title === 'string' && schema.title) return schema.title
  return name.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

// `float | Provider`: the polymorphic marker covers the whole node, the plain alternative is still in `anyOf`.
export function scalarBranchFor(resolved: Schema, defs: Defs): Schema | null {
  for (const branch of asList(resolved.anyOf)) {
    if (branch.$ref || branch.type === 'null') continue
    return resolveSchema(branch, defs)
  }
  return null
}

export function isParseableDateTime(value: unknown): boolean {
  // Seconds are optional: the portal stores what it was given, and `2026-06-17T17:10` is a common form.
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?/.test(String(value))
}

// The value for an <input type=datetime-local>.
export function toDatetimeLocal(value: unknown): string {
  if (!value) return ''
  const text = String(value)
  const match = text.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?)/)
  return match?.[1] ?? text.slice(0, 19)
}

export type EnumOption = { value: unknown; label: string }

// The JSON schema's domain is the truth; `x-pyobs-choices` only gives labels (ignored unless exactly one label fits).
export function enumOptions(resolved: Schema): EnumOption[] {
  const values = Array.isArray(resolved.enum) ? resolved.enum : [resolved.const]
  const metadata = Array.isArray(resolved['x-pyobs-choices']) ? resolved['x-pyobs-choices'] : []
  return values.map((value) => {
    const labels = new Set(
      metadata
        .filter((m) => isObject(m) && m.value === value && typeof m.label === 'string')
        .map((m) => (m as { label: string }).label),
    )
    const [only] = [...labels]
    return { value, label: labels.size === 1 && only !== undefined ? only : String(value) }
  })
}

export type ModuleRefMarker = { interfaces?: string[]; required?: boolean }

// The modules that implement every interface of the marker (AND), or null when the portal can't say (free text).
export function moduleRefNames(marker: ModuleRefMarker, moduleRefs: ModuleRefs): string[] | null {
  if (!moduleRefs.available) return null
  const interfaces = marker.interfaces ?? []
  if (!interfaces.length) return []
  return interfaces.map((name) => moduleRefs.options[name] ?? []).reduce((a, b) => a.filter((n) => b.includes(n)))
}

export type PolymorphicMarker = { base: string; container?: string }

export type Control =
  | { kind: 'bool'; description?: string }
  | { kind: 'number'; integer: boolean; min?: number; max?: number; step: string }
  | { kind: 'string' }
  | { kind: 'enum'; options: EnumOption[] }
  | { kind: 'datetime' }
  | { kind: 'moduleRef'; names: string[] | null; required: boolean }
  // Nullable: a checkbox says set or unset, `branch` is what is set.
  | { kind: 'optional'; branch: Schema; description?: string }
  | { kind: 'tuple'; items: Schema[] }
  | { kind: 'array'; item: Schema }
  | { kind: 'map'; value: Schema }
  | { kind: 'object'; schema: Schema }
  | {
      kind: 'polymorphic'
      candidates: Candidate[]
      optional: boolean
      scalar: Schema | null
    }
  // The fallback for what is not understood or does not fit: shown and kept as JSON text, never dropped.
  | { kind: 'raw'; warning?: string }

function isNullable(resolved: Schema): boolean {
  const options = asList(resolved.anyOf)
  return options.some((o) => o.type === 'null')
}

const nonNull = (resolved: Schema): Schema[] => asList(resolved.anyOf).filter((o) => o.type !== 'null')

export function enumContains(options: EnumOption[], value: unknown): boolean {
  return options.some((o) => o.value === value)
}

function polymorphicCandidate(marker: PolymorphicMarker, ctx: FormContext, value: unknown) {
  const candidates = ctx.polymorphic[marker.base] ?? []
  const hasClass = isObject(value) && value.class !== undefined
  return { candidates, hasClass, existing: hasClass ? candidates.find((c) => c.class === (value as Schema).class) : undefined }
}

// What a schema node is, for this value. `value` matters only where a stored value doesn't fit the node (a string in a
// number field, an enum member that no longer exists): such a value becomes `raw` with a warning and is kept.
export function classify(resolved: Schema, ctx: FormContext, value: unknown): Control {
  const polymorphic = resolved['x-pyobs-polymorphic'] as PolymorphicMarker | undefined
  if (polymorphic) {
    const { candidates, hasClass, existing } = polymorphicCandidate(polymorphic, ctx, value)
    // No candidates, or a stored class that isn't one of them (uninstalled script package, old file): keep it as it is.
    if (!candidates.length || (hasClass && !existing)) return { kind: 'raw' }
    return {
      kind: 'polymorphic',
      candidates,
      optional: polymorphic.container === 'optional',
      scalar: scalarBranchFor(resolved, ctx.defs),
    }
  }
  const moduleRef = resolved['x-pyobs-module-ref'] as ModuleRefMarker | undefined
  if (moduleRef) return { kind: 'moduleRef', names: moduleRefNames(moduleRef, ctx.moduleRefs), required: !!moduleRef.required }

  if (Array.isArray(resolved.anyOf)) {
    const branches = nonNull(resolved)
    if (branches.some((o) => resolveSchema(o, ctx.defs).format === 'date-time')) return classifyDatetime(value)
    if (branches.length === 1) {
      const branch = { ...resolveSchema(branches[0], ctx.defs) }
      if (branch['x-pyobs-choices'] === undefined && resolved['x-pyobs-choices'] !== undefined) {
        branch['x-pyobs-choices'] = resolved['x-pyobs-choices']
      }
      if (isNullable(resolved)) {
        return { kind: 'optional', branch, description: typeof resolved.description === 'string' ? resolved.description : undefined }
      }
      return classify(branch, ctx, value)
    }
    return { kind: 'raw' }
  }

  if (Array.isArray(resolved.enum) || 'const' in resolved) {
    const options = enumOptions(resolved)
    const initial = value !== undefined ? value : resolved.default
    if (initial !== undefined && !enumContains(options, initial)) {
      return { kind: 'raw', warning: "Stored value isn't one of this field's allowed options." }
    }
    return { kind: 'enum', options }
  }
  if (resolved.format === 'date-time') return classifyDatetime(value)

  switch (resolved.type) {
    case 'boolean':
      return { kind: 'bool', description: typeof resolved.description === 'string' ? resolved.description : undefined }
    case 'integer':
    case 'number': {
      if (value !== undefined && value !== null && (typeof value !== 'number' || Number.isNaN(value))) {
        return { kind: 'raw', warning: "Stored value doesn't match this field's type (expected a number)." }
      }
      const integer = resolved.type === 'integer'
      const min = resolved.exclusiveMinimum ?? resolved.minimum
      const max = resolved.exclusiveMaximum ?? resolved.maximum
      const decimals = resolved.decimals
      return {
        kind: 'number',
        integer,
        min: typeof min === 'number' ? min : undefined,
        max: typeof max === 'number' ? max : undefined,
        step: typeof decimals === 'number' ? String(Math.pow(10, -decimals)) : integer ? '1' : 'any',
      }
    }
    case 'string':
      return value !== undefined && value !== null && typeof value !== 'string'
        ? { kind: 'raw', warning: "Stored value doesn't match this field's type (expected text)." }
        : { kind: 'string' }
    case 'array':
      if (Array.isArray(resolved.prefixItems)) return { kind: 'tuple', items: asList(resolved.prefixItems).map((s) => resolveSchema(s, ctx.defs)) }
      return { kind: 'array', item: resolveSchema(asSchema(resolved.items), ctx.defs) }
    case 'object':
      // A map has `additionalProperties` and no fixed properties (`dict[str, Script]`).
      if (resolved.additionalProperties && !resolved.properties) {
        return { kind: 'map', value: resolveSchema(asSchema(resolved.additionalProperties), ctx.defs) }
      }
      return { kind: 'object', schema: resolved }
    default:
      return { kind: 'raw' }
  }
}

function classifyDatetime(value: unknown): Control {
  if (value !== undefined && value !== null && !isParseableDateTime(value)) {
    return { kind: 'raw', warning: "Stored value isn't a recognizable date/time." }
  }
  return { kind: 'datetime' }
}

// Whether a field takes the whole width (a form of its own) or sits beside its label (a single control).
export function isStructural(resolved: Schema, ctx: FormContext): boolean {
  if (resolved['x-pyobs-polymorphic']) return !scalarBranchFor(resolved, ctx.defs)
  if (Array.isArray(resolved.anyOf)) {
    const branches = nonNull(resolved)
    if (branches.some((o) => resolveSchema(o, ctx.defs).format === 'date-time')) return false
    if (branches.length === 1) return isStructural(resolveSchema(branches[0], ctx.defs), ctx)
    return false
  }
  if (resolved.enum || resolved.format === 'date-time') return false
  if (resolved.type === 'array' && resolved.prefixItems) return false
  // A list of plain values is compact, a list of forms is not.
  if (resolved.type === 'array') return isStructural(resolveSchema(asSchema(resolved.items), ctx.defs), ctx)
  return resolved.type === 'object'
}

// What the portal's form would hand back for this node if the user touched nothing: every field filled with its
// default, a nullable one unset, the first class of a polymorphic one. Fields and keys the form doesn't know stay as
// they are (the portal's editor drops them; here an edit never loses data it did not show).
export function normalize(schema: Schema, ctx: FormContext, value: unknown): unknown {
  const resolved = resolveSchema(schema, ctx.defs)
  const control = classify(resolved, ctx, value)
  const missing = value === undefined || value === null
  switch (control.kind) {
    case 'bool':
      return missing ? !!resolved.default : !!value
    case 'number': {
      if (!missing) return value
      const initial = typeof resolved.default === 'number' ? resolved.default : 0
      return control.integer ? Math.trunc(initial) : initial
    }
    case 'string':
      return missing ? (typeof resolved.default === 'string' ? resolved.default : '') : value
    case 'enum':
      return value !== undefined ? value : (resolved.default ?? control.options[0]?.value)
    case 'datetime':
      return missing ? null : value
    case 'moduleRef': {
      if (!missing && value !== '') return value
      return control.required && control.names?.length === 1 ? control.names[0] : ''
    }
    case 'optional':
      return missing ? null : normalize(control.branch, ctx, value)
    case 'tuple':
      return control.items.map((item, i) => normalize(item, ctx, Array.isArray(value) ? value[i] : undefined))
    case 'array':
      return Array.isArray(value) ? value.map((v) => normalize(control.item, ctx, v)) : []
    case 'map': {
      const out: Record<string, unknown> = {}
      if (isObject(value)) for (const [k, v] of Object.entries(value)) out[k] = normalize(control.value, ctx, v)
      return out
    }
    case 'object': {
      const out: Record<string, unknown> = isObject(value) ? { ...value } : {}
      for (const [name, prop] of Object.entries(asSchema(control.schema.properties))) {
        if (ctx.ignored.has(name)) continue
        out[name] = normalize(asSchema(prop), ctx, out[name])
      }
      return out
    }
    case 'polymorphic':
      return normalizePolymorphic(resolved, control, ctx, value)
    case 'raw':
      return missing ? null : value
  }
}

function normalizePolymorphic(
  resolved: Schema,
  control: Extract<Control, { kind: 'polymorphic' }>,
  ctx: FormContext,
  value: unknown,
): unknown {
  const marker = resolved['x-pyobs-polymorphic'] as PolymorphicMarker
  const { existing, hasClass } = polymorphicCandidate(marker, ctx, value)
  if (existing) return { ...(value as Schema), ...(candidateValue(existing, ctx, value) as Schema) }
  // A plain value next to the classes (`float | Provider`): it stays the plain value.
  if (control.scalar && !hasClass && value !== undefined && value !== null) return normalize(control.scalar, ctx, value)
  if (control.scalar && !hasClass) return normalize(control.scalar, ctx, undefined)
  // Optional with no stored class: unset, unless there is only one class to choose.
  if (control.optional && control.candidates.length !== 1) return null
  const first = control.candidates[0]
  return first ? selectCandidate(first, ctx, isObject(value) ? value : undefined) : null
}

// `class` belongs to the selector, never to the form of the class.
const candidateContext = (candidate: Candidate, ctx: FormContext): FormContext => ({
  ...ctx,
  defs: { ...ctx.defs, ...asSchema(candidate.schema.$defs) } as Defs,
  ignored: new Set([...ctx.ignored, 'class']),
})

// The fields of a candidate class, filled in (without `class`).
function candidateValue(candidate: Candidate, ctx: FormContext, value: unknown): unknown {
  return normalize({ ...candidate.schema, type: candidate.schema.type ?? 'object' }, candidateContext(candidate, ctx), value)
}

// The value after picking a class: `{class, ...its fields}`, from `previous` where the fields fit.
export function selectCandidate(candidate: Candidate, ctx: FormContext, previous?: Record<string, unknown>): Schema {
  return { class: candidate.class, ...(candidateValue(candidate, ctx, previous) as Schema) }
}

// The context for the form of a candidate class (its own `$defs` win over the outer ones).
export function contextOfCandidate(candidate: Candidate, ctx: FormContext): FormContext {
  return candidateContext(candidate, ctx)
}

export const POLYMORPHIC_SCALAR = '__pyobs_scalar__'

// What the class selector shows for a value: '' (none), the scalar entry, or a class name.
export function polymorphicMode(control: Extract<Control, { kind: 'polymorphic' }>, value: unknown): string {
  if (isObject(value) && typeof value.class === 'string') return value.class
  if (control.scalar && value !== null && value !== undefined) return POLYMORPHIC_SCALAR
  if (control.scalar && !control.optional) return POLYMORPHIC_SCALAR
  return control.optional && control.candidates.length !== 1 ? '' : (control.candidates[0]?.class ?? '')
}

// The classes for the selector, grouped by the folder of their `path` ('' is no group).
export function groupCandidates(candidates: Candidate[]): { label: string; candidates: Candidate[] }[] {
  const groups = new Map<string, Candidate[]>()
  for (const c of candidates) {
    const label = c.path ? c.path.split('/').slice(0, -1).join('/') : ''
    groups.set(label, [...(groups.get(label) ?? []), c])
  }
  return [...groups].map(([label, list]) => ({ label, candidates: list }))
}

// `script_tree()`'s `$polymorphic` registry to `{base: [{class, title, schema}]}`: a candidate that has no schema of
// its own points (`path`) into the tree.
export function resolvePolymorphicCandidates(tree: unknown): PolymorphicMap {
  const registry = isObject(tree) && isObject(tree.$polymorphic) ? tree.$polymorphic : {}
  const out: PolymorphicMap = {}
  for (const [base, entry] of Object.entries(registry)) {
    const list = isObject(entry) && Array.isArray(entry.candidates) ? entry.candidates : []
    out[base] = list.filter(isObject).map((c) => {
      if (isObject(c.schema)) return c as unknown as Candidate
      let node: unknown = tree
      for (const part of String(c.path ?? '').split('/')) node = isObject(node) ? node[part] : undefined
      return { class: String(c.class), title: String(c.title ?? c.class), schema: isObject(node) ? asSchema(node.schema) : {} }
    })
  }
  return out
}

// JSON text for the `raw` fallback; null when the text isn't JSON (the field keeps its last good value).
export function parseRaw(text: string): { ok: true; value: unknown } | { ok: false } {
  if (!text.trim()) return { ok: true, value: null }
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch {
    return { ok: false }
  }
}

export const dumpRaw = (value: unknown): string => (value === undefined || value === null ? '' : JSON.stringify(value, null, 2))

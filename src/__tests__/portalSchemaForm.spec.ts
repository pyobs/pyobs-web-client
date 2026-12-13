import { describe, it, expect } from 'vitest'
import {
  classify,
  enumOptions,
  groupCandidates,
  isStructural,
  makeContext,
  moduleRefNames,
  normalize,
  polymorphicMode,
  prettyLabel,
  resolvePolymorphicCandidates,
  resolveSchema,
  selectCandidate,
  toDatetimeLocal,
  type Candidate,
  type Schema,
} from '../features/portal/schemaForm'

const ctx = makeContext()
const num = { type: 'number' }
const str = { type: 'string' }

describe('resolveSchema', () => {
  it('follows a $ref and lets siblings override', () => {
    const defs = { A: { type: 'object', title: 'A', properties: {} } }
    expect(resolveSchema({ $ref: '#/$defs/A', title: 'Mine' }, defs)).toEqual({ type: 'object', title: 'Mine', properties: {} })
  })
  it('unwraps a single allOf', () => {
    expect(resolveSchema({ allOf: [{ type: 'string' }], description: 'd' }, {})).toMatchObject({ type: 'string', description: 'd' })
  })
})

describe('prettyLabel', () => {
  it('uses the title, an override, or the humanized name', () => {
    expect(prettyLabel('max_airmass')).toBe('Max Airmass')
    expect(prettyLabel('ra')).toBe('RA')
    expect(prettyLabel('x', { title: 'Mine' })).toBe('Mine')
  })
})

describe('classify', () => {
  it('reads scalars and bounds', () => {
    expect(classify({ type: 'integer', minimum: 1, maximum: 5 }, ctx, 2)).toMatchObject({ kind: 'number', integer: true, min: 1, max: 5, step: '1' })
    expect(classify({ type: 'number', decimals: 2 }, ctx, undefined)).toMatchObject({ integer: false, step: '0.01' })
    expect(classify(str, ctx, 'a')).toEqual({ kind: 'string' })
    expect(classify({ type: 'boolean' }, ctx, true)).toMatchObject({ kind: 'bool' })
  })

  it('keeps a value of the wrong type as raw with a warning (issue #101)', () => {
    expect(classify(num, ctx, 'x')).toMatchObject({ kind: 'raw' })
    expect(classify(num, ctx, NaN)).toMatchObject({ kind: 'raw' })
    expect(classify(num, ctx, null)).toMatchObject({ kind: 'number' })
    expect(classify(str, ctx, 5)).toMatchObject({ kind: 'raw' })
    expect(classify({ enum: ['a', 'b'] }, ctx, 'c')).toMatchObject({ kind: 'raw' })
    expect(classify({ enum: ['a', 'b'] }, ctx, 'b')).toMatchObject({ kind: 'enum' })
    expect(classify({ type: 'string', format: 'date-time' }, ctx, 'soon')).toMatchObject({ kind: 'raw' })
    expect(classify({ type: 'string', format: 'date-time' }, ctx, '2026-12-11T10:00:00')).toMatchObject({ kind: 'datetime' })
    // A stored time without seconds (a real portal has them) is a date/time field, not raw JSON.
    expect(classify({ type: 'string', format: 'date-time' }, ctx, '2026-06-17T17:10')).toMatchObject({ kind: 'datetime' })
    expect(toDatetimeLocal('2026-06-17T17:10')).toBe('2026-06-17T17:10')
    expect(toDatetimeLocal('2026-06-17T17:10:30.5+00:00')).toBe('2026-06-17T17:10:30')
    expect(classify({ type: 'string', format: 'date-time' }, ctx, 'soon')).toMatchObject({ kind: 'raw' })
  })

  it('makes a nullable field an optional with its branch', () => {
    const control = classify({ anyOf: [{ type: 'string' }, { type: 'null' }], description: 'Filter' }, ctx, null)
    expect(control).toEqual({ kind: 'optional', branch: { type: 'string' }, description: 'Filter' })
  })

  it('takes a union with a date-time as a date-time and other unions as raw', () => {
    expect(classify({ anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] }, ctx, null)).toEqual({ kind: 'datetime' })
    expect(classify({ anyOf: [num, str] }, ctx, 1)).toEqual({ kind: 'raw' })
  })

  it('tells tuples, arrays, maps and objects apart', () => {
    expect(classify({ type: 'array', prefixItems: [{ type: 'integer' }, { type: 'integer' }] }, ctx, [1, 2])).toMatchObject({ kind: 'tuple' })
    expect(classify({ type: 'array', items: str }, ctx, [])).toMatchObject({ kind: 'array', item: str })
    expect(classify({ type: 'object', additionalProperties: str }, ctx, {})).toMatchObject({ kind: 'map', value: str })
    expect(classify({ type: 'object', properties: { a: str } }, ctx, {})).toMatchObject({ kind: 'object' })
  })

  it('is raw for what it does not know', () => {
    expect(classify({}, ctx, 1)).toEqual({ kind: 'raw' })
  })

  it('reads enum labels from x-pyobs-choices only when one label fits', () => {
    const options = enumOptions({
      enum: [1, '1', true],
      'x-pyobs-choices': [
        { value: 1, label: 'One' },
        { value: '1', label: 'Text one' },
        { value: true, label: 'A' },
        { value: true, label: 'B' },
      ],
    })
    expect(options).toEqual([
      { value: 1, label: 'One' },
      { value: '1', label: 'Text one' },
      { value: true, label: 'true' },
    ])
  })
})

describe('module references (x-pyobs-module-ref)', () => {
  const refs = { available: true, options: { ICamera: ['cam1', 'cam2'], IData: ['cam1', 'sci'] } }
  it('intersects the modules of several interfaces', () => {
    expect(moduleRefNames({ interfaces: ['ICamera', 'IData'] }, refs)).toEqual(['cam1'])
  })
  it('is null (free text) when the portal cannot say', () => {
    expect(moduleRefNames({ interfaces: ['ICamera'] }, { available: false, options: {} })).toBeNull()
  })
  it('wins over the anyOf of an optional string', () => {
    const c = makeContext({}, { moduleRefs: refs })
    const field = { anyOf: [str, { type: 'null' }], 'x-pyobs-module-ref': { interfaces: ['ICamera'] } }
    expect(classify(field, c, null)).toMatchObject({ kind: 'moduleRef', names: ['cam1', 'cam2'] })
  })
  it('preselects the only module of a required field (issue #132), never of an optional one, never over a stored value', () => {
    const c = makeContext({}, { moduleRefs: { available: true, options: { ICamera: ['only'] } } })
    const required = { type: 'string', 'x-pyobs-module-ref': { interfaces: ['ICamera'], required: true } }
    const optional = { type: 'string', 'x-pyobs-module-ref': { interfaces: ['ICamera'] } }
    expect(normalize(required, c, undefined)).toBe('only')
    expect(normalize(optional, c, undefined)).toBe('')
    expect(normalize(required, c, 'old')).toBe('old')
  })
})

describe('normalize', () => {
  it('fills a form with defaults and keeps a nullable field unset (not [0, 0, 0, 0])', () => {
    const schema: Schema = {
      type: 'object',
      properties: {
        name: { type: 'string', default: 'x' },
        count: { type: 'integer' },
        window: { anyOf: [{ type: 'array', prefixItems: [{ type: 'integer' }, { type: 'integer' }] }, { type: 'null' }] },
        filter: { anyOf: [str, { type: 'null' }] },
        binning: { type: 'array', prefixItems: [{ type: 'integer', default: 1 }, { type: 'integer', default: 1 }] },
        on: { type: 'boolean' },
      },
    }
    expect(normalize(schema, ctx, {})).toEqual({ name: 'x', count: 0, window: null, filter: null, binning: [1, 1], on: false })
  })

  it('keeps stored values, and keys the form does not know', () => {
    const schema: Schema = { type: 'object', properties: { a: num } }
    expect(normalize(schema, ctx, { a: 3, extra: { deep: true } })).toEqual({ a: 3, extra: { deep: true } })
  })

  it('leaves ignored fields alone', () => {
    const c = makeContext({}, { ignored: new Set(['class']) })
    const schema: Schema = { type: 'object', properties: { class: str, a: num } }
    expect(normalize(schema, c, { class: 'pkg.X' })).toEqual({ class: 'pkg.X', a: 0 })
  })

  it('does not change a value that does not fit (round trip)', () => {
    expect(normalize(num, ctx, 'x')).toBe('x')
    expect(normalize({ enum: ['a', 'b'] }, ctx, 'zz')).toBe('zz')
    expect(normalize({ type: 'string', format: 'date-time' }, ctx, 'soon')).toBe('soon')
  })

  it('defaults an enum to its first member, and null stays null for an optional enum', () => {
    expect(normalize({ enum: ['a', 'b'] }, ctx, undefined)).toBe('a')
    expect(normalize({ anyOf: [{ enum: ['a', 'b'] }, { type: 'null' }] }, ctx, null)).toBeNull()
    expect(normalize({ anyOf: [num, { type: 'null' }] }, ctx, null)).toBeNull()
    expect(normalize({ anyOf: [{ type: 'object', properties: { a: num } }, { type: 'null' }] }, ctx, null)).toBeNull()
  })

  it('normalizes the items of arrays and maps', () => {
    const item = { type: 'object', properties: { a: { type: 'integer', default: 4 } } }
    expect(normalize({ type: 'array', items: item }, ctx, [{}, { a: 1 }])).toEqual([{ a: 4 }, { a: 1 }])
    expect(normalize({ type: 'object', additionalProperties: item }, ctx, { x: {} })).toEqual({ x: { a: 4 } })
    expect(normalize({ type: 'array', items: item }, ctx, undefined)).toEqual([])
  })

  it('resolves $ref and date-time defaults', () => {
    const c = makeContext({ Inner: { type: 'object', properties: { t: { type: 'integer', default: 7 } } } })
    expect(normalize({ $ref: '#/$defs/Inner' }, c, undefined)).toEqual({ t: 7 })
    expect(normalize({ type: 'string', format: 'date-time' }, ctx, undefined)).toBeNull()
  })
})

describe('polymorphic fields', () => {
  const a: Candidate = {
    class: 'pkg.scripts.A',
    title: 'A',
    path: 'imaging/A',
    schema: { type: 'object', properties: { n: { type: 'integer', default: 2 }, sub: { $ref: '#/$defs/Sub' } }, $defs: { Sub: { type: 'object', properties: { s: str } } } },
  }
  const b: Candidate = { class: 'pkg.scripts.B', title: 'B', schema: { type: 'object', properties: { m: num } } }
  const polymorphic = { Script: [a, b] }
  const c = makeContext({}, { polymorphic })
  const required = { 'x-pyobs-polymorphic': { base: 'Script' }, $ref: '#/$defs/Script' }
  const optional = { 'x-pyobs-polymorphic': { base: 'Script', container: 'optional' } }

  it('defaults to the first class and fills its fields, using the class own $defs', () => {
    expect(normalize(required, c, undefined)).toEqual({ class: 'pkg.scripts.A', n: 2, sub: { s: '' } })
  })

  it('treats the classless placeholder of a new list item as new, not as unmappable', () => {
    expect(normalize(required, c, {})).toEqual({ class: 'pkg.scripts.A', n: 2, sub: { s: '' } })
  })

  it('keeps the stored class and fields, fills missing ones', () => {
    expect(normalize(required, c, { class: 'pkg.scripts.B' })).toEqual({ class: 'pkg.scripts.B', m: 0 })
  })

  it('starts an optional field unset, unless there is exactly one class (issue #132)', () => {
    expect(normalize(optional, c, undefined)).toBeNull()
    const single = makeContext({}, { polymorphic: { Script: [a] } })
    expect(normalize(optional, single, undefined)).toMatchObject({ class: 'pkg.scripts.A' })
  })

  it('keeps an unmappable stored class untouched, as raw', () => {
    const stored = { class: 'gone.Script', x: 1 }
    expect(classify(required, c, stored)).toEqual({ kind: 'raw' })
    expect(normalize(required, c, stored)).toEqual(stored)
  })

  it('is raw when the base has no candidates', () => {
    expect(classify(required, makeContext(), undefined)).toEqual({ kind: 'raw' })
  })

  describe('with a plain alternative (exposure_time: float | Provider)', () => {
    const field = { 'x-pyobs-polymorphic': { base: 'Script' }, anyOf: [num, { $ref: '#/$defs/Script' }] }
    it('keeps a plain value as the fixed value, not the first class', () => {
      expect(normalize(field, c, 5)).toBe(5)
      const control = classify(field, c, 5)
      expect(control).toMatchObject({ kind: 'polymorphic', scalar: num })
      if (control.kind === 'polymorphic') {
        expect(polymorphicMode(control, 5)).toBe('__pyobs_scalar__')
        expect(polymorphicMode(control, { class: 'pkg.scripts.B' })).toBe('pkg.scripts.B')
      }
    })
    it('starts as the fixed value, and is not a full-width field', () => {
      expect(normalize(field, c, undefined)).toBe(0)
      expect(isStructural(field, c)).toBe(false)
    })
  })

  it('selectCandidate keeps the fields that fit when the class changes', () => {
    expect(selectCandidate(b, c, { m: 4 })).toEqual({ class: 'pkg.scripts.B', m: 4 })
    expect(selectCandidate(b, c)).toEqual({ class: 'pkg.scripts.B', m: 0 })
  })

  it('groups classes by the folder of their path', () => {
    expect(groupCandidates([a, b]).map((g) => [g.label, g.candidates.map((x) => x.title)])).toEqual([
      ['imaging', ['A']],
      ['', ['B']],
    ])
  })

  it('is structural without a plain alternative', () => {
    expect(isStructural(required, c)).toBe(true)
  })
})

describe('resolvePolymorphicCandidates', () => {
  it('resolves path references against the tree and passes inlined schemas through', () => {
    const tree = {
      imaging: { Dark: { schema: { type: 'object', properties: { e: num } } } },
      $polymorphic: {
        Script: { candidates: [{ class: 'pkg.Dark', title: 'Dark', path: 'imaging/Dark' }] },
        Provider: { candidates: [{ class: 'pkg.P', title: 'P', schema: { type: 'object' } }] },
      },
    }
    const map = resolvePolymorphicCandidates(tree)
    expect(map.Script?.[0]).toEqual({ class: 'pkg.Dark', title: 'Dark', schema: { type: 'object', properties: { e: num } } })
    expect(map.Provider?.[0]?.schema).toEqual({ type: 'object' })
  })
  it('is empty for a tree without a registry', () => {
    expect(resolvePolymorphicCandidates(null)).toEqual({})
  })
})

describe('isStructural', () => {
  it('is false for scalars, tuples and lists of plain values, true for forms', () => {
    expect(isStructural(str, ctx)).toBe(false)
    expect(isStructural({ type: 'array', prefixItems: [num, num] }, ctx)).toBe(false)
    expect(isStructural({ type: 'array', items: num }, ctx)).toBe(false)
    expect(isStructural({ type: 'array', items: { type: 'object', properties: {} } }, ctx)).toBe(true)
    expect(isStructural({ type: 'object', properties: {} }, ctx)).toBe(true)
    expect(isStructural({ anyOf: [{ type: 'object', properties: {} }, { type: 'null' }] }, ctx)).toBe(true)
  })
})

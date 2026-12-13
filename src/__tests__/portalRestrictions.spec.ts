import { describe, it, expect, vi } from 'vitest'
import type { PortalAdapter } from '../features/portal/adapter'
import { fetchRestrictions } from '../features/portal/api'
import { boundSchema, constraintBounds, mergeGlobals, meritBounds, parseRestrictions } from '../features/portal/restrictions'
import { CONSTRAINT_PREFIX as C } from '../features/portal/typedList'
import { draftOf, draftErrors } from '../features/portal/taskForm'

const schemas = {
  AirmassConstraint: { type: 'object', properties: { max_airmass: { type: 'number', default: 2, 'x-pyobs-stricter': 'lower' } } },
  MoonIlluminationConstraint: { type: 'object', properties: { max_phase: { type: 'number', default: 1, 'x-pyobs-stricter': 'lower' } } },
  SolarElevationConstraint: {
    type: 'object',
    properties: { min_elevation: { anyOf: [{ type: 'number' }, { type: 'null' }], default: null, 'x-pyobs-stricter': 'higher' }, other: { type: 'number' } },
  },
}
const globals = [
  { class: `${C}AirmassConstraint`, max_airmass: 1.5 },
  { class: `${C}MoonIlluminationConstraint` },
  { class: `${C}SolarElevationConstraint`, min_elevation: -12 },
]

describe('parseRestrictions', () => {
  it('reads the block of site/', () => {
    expect(parseRestrictions({ restrictions: { global_constraints: [...globals, { nope: 1 }], max_merit: 1, max_priority: 5 } })).toEqual({
      globalConstraints: globals,
      maxMerit: 1,
      maxPriority: 5,
    })
  })
  it('has none for an account without limits, and for what is not understood', () => {
    expect(parseRestrictions({ restrictions: null })).toBeNull()
    expect(parseRestrictions({})).toBeNull()
    expect(parseRestrictions({ restrictions: { global_constraints: 'x', max_merit: 1, max_priority: 1 } })).toBeNull()
    expect(parseRestrictions('x')).toBeNull()
  })
})

describe('bounds', () => {
  it('turns stricter-when-lower into a maximum and stricter-when-higher into a minimum, defaults for what the global leaves out', () => {
    expect(constraintBounds(globals, schemas, C)).toEqual({
      AirmassConstraint: { max_airmass: ['max', 1.5] },
      MoonIlluminationConstraint: { max_phase: ['max', 1] },
      SolarElevationConstraint: { min_elevation: ['min', -12] },
    })
  })

  it('takes the stricter of two globals of a type, and no bound where the global has no limit', () => {
    const two = [
      { class: `${C}AirmassConstraint`, max_airmass: 2 },
      { class: `${C}AirmassConstraint`, max_airmass: 1.2 },
      { class: `${C}SolarElevationConstraint` },
    ]
    const bounds = constraintBounds(two, schemas, C)
    expect(bounds.AirmassConstraint).toEqual({ max_airmass: ['max', 1.2] })
    expect(bounds.SolarElevationConstraint).toBeUndefined()
  })

  it('caps the merit factors', () => {
    const merits = { AirmassMerit: { properties: { weight: { type: 'number', 'x-pyobs-merit-factor': true }, other: { type: 'number' } } } }
    expect(meritBounds(merits, 1)).toEqual({ AirmassMerit: { weight: ['max', 1] } })
  })

  it('tightens a schema, also in a nullable field, and never loosens or changes the original', () => {
    const original = JSON.stringify(schemas)
    const air = boundSchema(schemas.AirmassConstraint, { max_airmass: ['max', 1.5] })
    expect((air.properties as Record<string, { maximum?: number }>).max_airmass?.maximum).toBe(1.5)
    const sun = boundSchema(schemas.SolarElevationConstraint, { min_elevation: ['min', -12] })
    expect(JSON.stringify(sun)).toContain('"minimum":-12')
    const tight = boundSchema({ type: 'object', properties: { x: { type: 'number', maximum: 1 } } }, { x: ['max', 3] })
    expect((tight.properties as Record<string, { maximum?: number }>).x?.maximum).toBe(1)
    expect(JSON.stringify(schemas)).toBe(original)
    expect(boundSchema(schemas.AirmassConstraint, undefined)).toBe(schemas.AirmassConstraint)
  })
})

describe('mergeGlobals', () => {
  it('adds the missing globals as copies, locks all types, leaves the entries alone', () => {
    const entries = [{ class: `${C}AirmassConstraint`, max_airmass: 1.2 }, { class: `${C}TimeConstraint` }]
    const merged = mergeGlobals(entries, globals, C)
    expect(merged.added).toEqual(['MoonIlluminationConstraint', 'SolarElevationConstraint'])
    expect(merged.locked).toEqual(['AirmassConstraint', 'MoonIlluminationConstraint', 'SolarElevationConstraint'])
    expect(merged.entries.map((e) => e.class.split('.').pop())).toEqual(['AirmassConstraint', 'TimeConstraint', 'MoonIlluminationConstraint', 'SolarElevationConstraint'])
    expect(merged.entries[0]).toEqual(entries[0])
    expect(merged.entries[3]).not.toBe(globals[2])
  })
})

describe('the priority limit', () => {
  const task = { priority: 3, name: 'x', duration: 60 } as never
  it('is the limit of the account when it is lower', () => {
    const draft = { ...draftOf({ ...(task as object), id: 'T', active: false } as never), priority: '3' }
    expect(draftErrors(draft, 5).priority).toBeUndefined()
    expect(draftErrors(draft, 2).priority).toBe('Between 0 and 2.')
  })
})

describe('fetchRestrictions', () => {
  const api = (data: unknown, status = 200): PortalAdapter => ({ request: vi.fn().mockResolvedValue({ status, data, available: true }), signedIn: () => true })
  it('gives the limits, or null for an account without', async () => {
    expect(await fetchRestrictions(api({ restrictions: { global_constraints: [], max_merit: 1, max_priority: 2 } }))).toEqual({
      ok: true,
      value: { globalConstraints: [], maxMerit: 1, maxPriority: 2 },
    })
    expect(await fetchRestrictions(api({ restrictions: null }))).toEqual({ ok: true, value: null })
  })
  it('is an error when the portal has no site/', async () => {
    expect(await fetchRestrictions(api({}, 404))).toMatchObject({ ok: false })
  })
})

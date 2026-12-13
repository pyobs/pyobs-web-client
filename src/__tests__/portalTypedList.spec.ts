import { describe, it, expect } from 'vitest'
import type { PortalObject } from '../features/portal/api'
import {
  CONSTRAINT_PREFIX as C,
  addEntry,
  availableTypes,
  describeListChanges,
  listBody,
  normalizeEntry,
  normalizeList,
  removeEntry,
  sameList,
  typeOfClass,
} from '../features/portal/typedList'

const schemas = {
  AirmassConstraint: {
    type: 'object',
    properties: {
      max_airmass: { type: 'number', title: 'Max airmass', default: 2 },
      cost: { type: 'number' },
      window: { anyOf: [{ type: 'array', prefixItems: [{ type: 'integer' }, { type: 'integer' }] }, { type: 'null' }] },
    },
  },
  MoonConstraint: { type: 'object', properties: { min_distance: { type: 'number', default: 30 } } },
}
const airmass = (extra: Record<string, unknown> = {}): PortalObject => ({ class: `${C}AirmassConstraint`, max_airmass: 1.5, ...extra })

describe('typeOfClass', () => {
  it('takes the short name, also for a class of another package', () => {
    expect(typeOfClass(`${C}MoonConstraint`, C)).toBe('MoonConstraint')
    expect(typeOfClass('other.pkg.SunConstraint', C)).toBe('SunConstraint')
  })
})

describe('normalizeEntry', () => {
  it('fills the fields the form knows, keeps the class and unknown keys, and does not invent runtime fields', () => {
    const entry = normalizeEntry({ class: `${C}AirmassConstraint`, legacy: 1 }, schemas, C)
    expect(entry).toEqual({ class: `${C}AirmassConstraint`, legacy: 1, max_airmass: 2, window: null })
  })
  it('leaves an entry of an unknown type as it is', () => {
    const entry = { class: `${C}GoneConstraint`, x: [1, { y: 2 }] }
    expect(normalizeEntry(entry, schemas, C)).toEqual(entry)
    expect(normalizeEntry(entry, schemas, C)).not.toBe(entry)
  })
  it('is stable', () => {
    const once = normalizeList([airmass()], schemas, C)
    expect(normalizeList(once, schemas, C)).toEqual(once)
  })
})

describe('adding and removing', () => {
  it('offers the types not in the list yet, sorted', () => {
    expect(availableTypes(schemas, [], C)).toEqual(['AirmassConstraint', 'MoonConstraint'])
    expect(availableTypes(schemas, [airmass()], C)).toEqual(['MoonConstraint'])
  })
  it('adds a type with its defaults and ignores one without a schema', () => {
    expect(addEntry([], 'MoonConstraint', schemas, C)).toEqual([{ class: `${C}MoonConstraint`, min_distance: 30 }])
    expect(addEntry([airmass()], 'Nope', schemas, C)).toHaveLength(1)
  })
  it('removes by position and leaves the rest', () => {
    const list = [airmass(), { class: `${C}MoonConstraint` }]
    expect(removeEntry(list, 0)).toEqual([{ class: `${C}MoonConstraint` }])
    expect(list).toHaveLength(2)
  })
})

describe('sameList', () => {
  it('ignores key order', () => {
    expect(sameList([{ class: 'a', x: 1, y: 2 }], [{ y: 2, x: 1, class: 'a' }])).toBe(true)
    expect(sameList([{ class: 'a', x: 1 }], [{ class: 'a', x: 2 }])).toBe(false)
    expect(sameList([{ class: 'a' }], [])).toBe(false)
  })
})

describe('listBody', () => {
  it('copies a list of entries with a class, nothing shared', () => {
    const list = [airmass({ window: [1, 2] })]
    const body = listBody(list)
    expect(body).toEqual(list)
    expect(body?.[0]).not.toBe(list[0])
  })
  it('is null for an entry without a class, and takes the empty list (clears it)', () => {
    expect(listBody([{ max_airmass: 2 } as never])).toBeNull()
    expect(listBody([{ class: '' }])).toBeNull()
    expect(listBody([null as never])).toBeNull()
    expect(listBody([])).toEqual([])
  })
})

describe('describeListChanges', () => {
  it('lists added and removed types and changed fields with the form labels', () => {
    const before = normalizeList([airmass(), { class: `${C}MoonConstraint` }], schemas, C)
    const after = [
      { ...before[0]!, max_airmass: 2.5 },
      { class: `${C}SunConstraint` },
    ]
    expect(describeListChanges(before, after, schemas, C)).toEqual([
      { label: 'AirmassConstraint: Max airmass', from: '1.5', to: '2.5' },
      { label: 'MoonConstraint', from: 'there', to: 'removed' },
      { label: 'SunConstraint', from: 'not there', to: 'added' },
    ])
  })
  it('shows an unset field as not set and shortens long values; runtime fields are never listed', () => {
    const before = [{ class: `${C}AirmassConstraint`, window: null, cost: 1 }]
    const after = [{ class: `${C}AirmassConstraint`, window: [1, 2], cost: 5, note: 'x'.repeat(100) }]
    const changes = describeListChanges(before, after, schemas, C)
    expect(changes.map((c) => c.label)).toEqual(['AirmassConstraint: Window', 'AirmassConstraint: note'])
    expect(changes[0]).toMatchObject({ from: 'none', to: '[1,2]' })
    expect(changes[1]).toMatchObject({ from: 'not set' })
    expect(changes[1]!.to.length).toBe(80)
  })
  it('is empty for equal lists', () => {
    expect(describeListChanges([airmass()], [airmass()], schemas, C)).toEqual([])
  })
})

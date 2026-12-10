import { describe, expect, it } from 'vitest'
import type { PortalObject } from '@/features/portal/api'
import {
  angleNote,
  changedTarget,
  formatAngle,
  parseAngle,
  targetDraftOf,
  describeTargetChanges,
  targetErrors,
  targetFieldsOf,
} from '@/features/portal/targetForm'

const SIDEREAL = 'pyobs.robotic.scheduler.targets.SiderealTarget'
const siderealSchema = {
  properties: { name: { type: 'string', title: 'Name' }, ra: { type: 'number', title: 'Ra' }, dec: { type: 'number', title: 'Dec' } },
}
const target: PortalObject = { class: SIDEREAL, name: 'Andromeda', ra: 10.68, dec: 41.27 }

describe('targetFieldsOf', () => {
  it('reads the fields of a sidereal target, name first, with labels for RA and Dec', () => {
    const fields = targetFieldsOf(SIDEREAL, { properties: { ra: { type: 'number' }, name: { type: 'string' }, dec: { type: 'number' } } })
    expect(fields).toEqual([
      { key: 'name', kind: 'text', label: 'name' },
      { key: 'ra', kind: 'number', label: 'RA' },
      { key: 'dec', kind: 'number', label: 'Dec' },
    ])
  })

  it('uses the schema title for other classes', () => {
    const fields = targetFieldsOf('x.HelioprojectiveTarget', {
      properties: { name: { type: 'string', title: 'Name' }, tx: { type: 'number', title: 'Tx' } },
    })
    expect(fields?.map((f) => f.label)).toEqual(['Name', 'Tx'])
  })

  it('refuses a class with a field it cannot edit, or without a name', () => {
    expect(targetFieldsOf('x.DynamicTarget', { properties: { name: { type: 'string' }, picker: { $ref: '#/$defs/Picker' } } })).toBeNull()
    expect(targetFieldsOf('x.T', { properties: { name: { type: 'string' }, list: { type: 'array' } } })).toBeNull()
    expect(targetFieldsOf('x.T', { properties: { ra: { type: 'number' } } })).toBeNull()
    expect(targetFieldsOf('x.T', undefined)).toBeNull()
  })
})

describe('parseAngle', () => {
  it('takes a plain number as degrees, with a comma too', () => {
    expect(parseAngle('10.68', 'ra')).toBe(10.68)
    expect(parseAngle(' 10,68 ', 'ra')).toBe(10.68)
    expect(parseAngle('-12.5', 'dec')).toBe(-12.5)
  })

  it('takes hh:mm:ss as hours for RA', () => {
    expect(parseAngle('00:42:43.2', 'ra')).toBe(10.68)
    expect(parseAngle('00 42 43.2', 'ra')).toBe(10.68)
    expect(parseAngle('00h42m43.2s', 'ra')).toBe(10.68)
    expect(parseAngle('12:30', 'ra')).toBe(187.5)
  })

  it('takes dd:mm:ss as degrees for Dec, with the sign', () => {
    expect(parseAngle('+41:16:12', 'dec')).toBe(41.27)
    expect(parseAngle('41 16 12', 'dec')).toBe(41.27)
    expect(parseAngle("41°16'12\"", 'dec')).toBe(41.27)
    expect(parseAngle('-00:30:00', 'dec')).toBe(-0.5)
  })

  it('refuses what is no angle or out of range', () => {
    for (const text of ['', 'abc', '12h', '10:60:00', '10:30:60', '10:30.5:00', '1:2:3:4', '24:00:00', '-01:00:00', '360', '-1', 'NaN', '1e3']) {
      expect(parseAngle(text, 'ra'), text).toBeNull()
    }
    for (const text of ['', '90.1', '-91', '91:00:00', '10:60:00']) expect(parseAngle(text, 'dec'), text).toBeNull()
    expect(parseAngle('90', 'dec')).toBe(90)
    expect(parseAngle('0', 'ra')).toBe(0)
  })
})

describe('formatAngle', () => {
  it('writes RA as hours and Dec with its sign', () => {
    expect(formatAngle(10.68, 'ra')).toBe('00:42:43.20')
    expect(formatAngle(41.27, 'dec')).toBe('+41:16:12.0')
    expect(formatAngle(-0.5, 'dec')).toBe('-00:30:00.0')
  })

  it('carries rounding up instead of writing 60 seconds, and wraps RA at 24 h', () => {
    expect(formatAngle(359.999999, 'ra')).toBe('00:00:00.00')
    expect(formatAngle(-0.00001, 'dec')).toBe('+00:00:00.0')
  })
})

describe('angleNote', () => {
  it('says what was understood for RA and Dec of a sidereal target only', () => {
    expect(angleNote(SIDEREAL, 'ra', '00:42:43.2')).toBe('10.68° = 00:42:43.20')
    expect(angleNote(SIDEREAL, 'dec', '41.27')).toBe('41.27° = +41:16:12.0')
    expect(angleNote(SIDEREAL, 'ra', 'abc')).toBe('')
    expect(angleNote(SIDEREAL, 'name', 'x')).toBe('')
    expect(angleNote('x.HelioprojectiveTarget', 'tx', '5')).toBe('')
  })
})

describe('targetErrors and changedTarget', () => {
  const fields = targetFieldsOf(SIDEREAL, siderealSchema)!

  it('has no errors for the target as read', () => {
    expect(targetErrors(SIDEREAL, fields, targetDraftOf(target, fields))).toEqual({})
  })

  it('starts RA and Dec of a sidereal target as sexagesimal text, without float noise', () => {
    expect(targetDraftOf(target, fields)).toEqual({ name: 'Andromeda', ra: '00:42:43.20', dec: '+41:16:12.0' })
    const noisy: PortalObject = { ...target, ra: 245.39712499999996, dec: -84.93824166666667 }
    expect(targetDraftOf(noisy, fields)).toMatchObject({ ra: '16:21:35.31', dec: '-84:56:17.7' })
    // left alone, the exact stored value is kept
    expect(changedTarget(noisy, fields, targetDraftOf(noisy, fields))).toBeNull()
    expect(changedTarget(noisy, fields, { ...targetDraftOf(noisy, fields), name: 'B' })).toEqual({ ...noisy, name: 'B' })
  })

  it('names what is wrong per field', () => {
    const errors = targetErrors(SIDEREAL, fields, { name: ' ', ra: '25h', dec: '95' })
    expect(Object.keys(errors).sort()).toEqual(['dec', 'name', 'ra'])
    expect(targetErrors(SIDEREAL, fields, { name: 'x'.repeat(31), ra: '1', dec: '1' }).name).toContain('30')
  })

  it('checks plain numbers of other classes', () => {
    const f = targetFieldsOf('x.HelioprojectiveTarget', { properties: { name: { type: 'string' }, tx: { type: 'number' } } })!
    expect(targetErrors('x.HelioprojectiveTarget', f, { name: 'Sun', tx: 'a' }).tx).toBeDefined()
    expect(targetErrors('x.HelioprojectiveTarget', f, { name: 'Sun', tx: '-5,5' })).toEqual({})
  })

  it('sends nothing when nothing changed, even if the text only looks different', () => {
    expect(changedTarget(target, fields, targetDraftOf(target, fields))).toBeNull()
    expect(changedTarget(target, fields, { name: 'Andromeda', ra: '10.68', dec: '41.27' })).toBeNull()
    // The same value written as hours is the same target.
    expect(changedTarget(target, fields, { name: 'Andromeda', ra: '00:42:43.2', dec: '41.27' })).toBeNull()
  })

  it('sends the whole target with the changed fields as numbers, and keeps what the form does not know', () => {
    const wider: PortalObject = { ...target, epoch: 2000 }
    const next = changedTarget(wider, fields, { name: ' Andromeda B ', ra: '00:42:44.3', dec: '+41:16:09' })
    expect(next).toEqual({ class: SIDEREAL, name: 'Andromeda B', ra: 10.68458333, dec: 41.26916667, epoch: 2000 })
  })

  it('leaves a field alone that is not valid yet', () => {
    expect(changedTarget(target, fields, { name: 'Andromeda', ra: 'abc', dec: '41.27' })).toBeNull()
  })
})

describe('describeTargetChanges', () => {
  const fields = targetFieldsOf(SIDEREAL, siderealSchema)!

  it('lists the changed fields as the form shows them', () => {
    expect(describeTargetChanges(target, { ...target, name: 'B', ra: 15 }, fields)).toEqual([
      { label: 'Name', from: 'Andromeda', to: 'B' },
      { label: 'RA', from: '00:42:43.20', to: '01:00:00.00' },
    ])
  })

  it('writes degrees when the sexagesimal text would look the same', () => {
    expect(describeTargetChanges(target, { ...target, ra: 10.68000001 }, fields)).toEqual([{ label: 'RA', from: '10.68', to: '10.68000001' }])
  })
})

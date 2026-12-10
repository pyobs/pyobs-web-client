import { describe, it, expect } from 'vitest'
import { parseTask } from '../features/portal/api'
import { describeChanges, changedFields, copyDraftOf, copyErrors, draftErrors, draftOf } from '../features/portal/taskForm'

const task = (extra: Record<string, unknown> = {}) =>
  parseTask({
    id: 'M31',
    name: 'Andromeda',
    project: 'galaxies',
    duration: 1800,
    priority: 5.5,
    active: false,
    script: {},
    constraints: [],
    merits: [],
    target: null,
    ...extra,
  })!

describe('task form', () => {
  it('starts from the task, duration in minutes', () => {
    expect(draftOf(task())).toEqual({ name: 'Andromeda', priority: '5.5', minutes: '30', active: false })
    expect(draftOf(task({ duration: 100 })).minutes).toBe('1.67')
  })

  it('sends nothing when nothing changed', () => {
    expect(changedFields(task(), draftOf(task()))).toEqual({})
  })

  it('sends only what changed', () => {
    const t = task()
    expect(changedFields(t, { ...draftOf(t), priority: '7' })).toEqual({ priority: 7 })
    expect(changedFields(t, { ...draftOf(t), name: '  New  ', active: true })).toEqual({ name: 'New', active: true })
    expect(changedFields(t, { ...draftOf(t), minutes: '45' })).toEqual({ duration: 2700 })
    expect(changedFields(t, { ...draftOf(t), minutes: '0,5' })).toEqual({ duration: 30 })
  })

  it('leaves an odd duration alone when only another field changes', () => {
    const t = task({ duration: 100 })
    expect(changedFields(t, { ...draftOf(t), priority: '1' })).toEqual({ priority: 1 })
  })

  it('finds what cannot be sent', () => {
    const t = task()
    expect(draftErrors(draftOf(t))).toEqual({})
    expect(draftErrors({ ...draftOf(t), name: ' ', priority: 'x', minutes: '0' })).toEqual({
      name: 'A name is needed.',
      priority: 'A number is needed.',
      minutes: 'More than 0.',
    })
    expect(draftErrors({ ...draftOf(t), name: 'x'.repeat(31), priority: '10000' })).toMatchObject({
      name: 'At most 30 characters.',
      priority: 'Between 0 and 9999.',
    })
  })
})

describe('duplicate form', () => {
  it('suggests a name, and no code', () => {
    expect(copyDraftOf(task())).toEqual({ id: '', name: 'Andromeda copy' })
    expect(copyDraftOf(task({ name: 'x'.repeat(30) })).name).toHaveLength(30)
  })

  it('wants a code that fits a URL and is not the original', () => {
    const t = task()
    const ok = { id: 'M31b', name: 'Copy' }
    expect(copyErrors(ok, t)).toEqual({})
    expect(copyErrors({ ...ok, id: '' }, t).id).toBeDefined()
    expect(copyErrors({ ...ok, id: 'x'.repeat(11) }, t).id).toBe('At most 10 characters.')
    expect(copyErrors({ ...ok, id: 'a/b' }, t).id).toBeDefined()
    expect(copyErrors({ ...ok, id: 'a b' }, t).id).toBeDefined()
    expect(copyErrors({ ...ok, id: 'M31' }, t).id).toBe('Not the code of the original.')
    expect(copyErrors({ ...ok, name: ' ' }, t).name).toBeDefined()
  })
})

describe('describeChanges', () => {
  it('lists the changes in the words and units of the form', () => {
    const before = { name: 'A', priority: 1, duration: 600, active: false } as Parameters<typeof describeChanges>[0]
    expect(describeChanges(before, { name: 'B', priority: 2, duration: 90, active: true })).toEqual([
      { label: 'Name', from: 'A', to: 'B' },
      { label: 'Priority', from: '1', to: '2' },
      { label: 'Duration', from: '10 min', to: '1.5 min' },
      { label: 'Active', from: 'off', to: 'on' },
    ])
    expect(describeChanges(before, {})).toEqual([])
  })
})

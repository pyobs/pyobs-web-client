import { describe, it, expect, vi } from 'vitest'
import type { PortalAdapter } from '../features/portal/adapter'
import { createTask, fetchMe, fetchProjects } from '../features/portal/api'
import { blankNewTask, missingParts, newTaskBody, newTaskErrors, parseMe, parseProjects, writableProjects, type NewTaskParts } from '../features/portal/newTask'

const parts: NewTaskParts = { constraints: [], merits: [], target: null, script: { class: 'x.ImagingScript', count: 1 } }
const filled = { ...blankNewTask('MON'), id: 'T1', name: 'First', minutes: '5' }

describe('projects and me', () => {
  it('reads a page of projects and skips what is not one', () => {
    const raw = { results: [{ code: 'MON', name: 'Monet', users: ['tim'], public: false }, { name: 'no code' }, 4, { code: 'PUB', public: true }] }
    expect(parseProjects(raw)).toEqual([
      { code: 'MON', name: 'Monet', users: ['tim'], public: false },
      { code: 'PUB', name: '', users: [], public: true },
    ])
    expect(parseProjects([{ code: 'A' }])).toHaveLength(1)
    expect(parseProjects('nope')).toBeNull()
  })
  it('reads who the user is', () => {
    expect(parseMe({ username: 'tim', is_superuser: true, restricted: false })).toEqual({ username: 'tim', isSuperuser: true, restricted: false, canManageReservations: false })
    expect(parseMe({ username: 'tim', can_manage_reservations: true })?.canManageReservations).toBe(true)
    expect(parseMe({})).toBeNull()
  })
  it('offers the projects a user is a member of, all of them for a superuser', () => {
    const projects = parseProjects([{ code: 'A', users: ['tim'] }, { code: 'B', users: [], public: true }])!
    expect(writableProjects(projects, { username: 'tim', isSuperuser: false, restricted: false, canManageReservations: false }).map((p) => p.code)).toEqual(['A'])
    expect(writableProjects(projects, { username: 'root', isSuperuser: true, restricted: false, canManageReservations: false }).map((p) => p.code)).toEqual(['A', 'B'])
  })
})

describe('a new task', () => {
  it('starts inactive and says what is missing', () => {
    expect(blankNewTask().active).toBe(false)
    expect(Object.keys(newTaskErrors(blankNewTask(), ['MON'])).sort()).toEqual(['id', 'minutes', 'name', 'project'])
  })
  it('checks code, name, project, priority and duration', () => {
    const e = (change: object, max?: number) => newTaskErrors({ ...filled, ...change }, ['MON'], max)
    expect(e({})).toEqual({})
    expect(e({ id: 'a b' }).id).toBeDefined()
    expect(e({ id: 'new' }).id).toBeDefined()
    expect(e({ id: '12345678901' }).id).toBeDefined()
    expect(e({ name: 'x'.repeat(31) }).name).toBeDefined()
    expect(e({ project: 'OTHER' }).project).toBeDefined()
    expect(e({ priority: 'abc' }).priority).toBeDefined()
    expect(e({ priority: '5' }, 3).priority).toBe('Between 0 and 3.')
    expect(e({ minutes: '0' }).minutes).toBeDefined()
  })
  it('needs a script', () => {
    expect(missingParts({ ...parts, script: null })).toEqual(['Pick a script.'])
    expect(missingParts(parts)).toEqual([])
  })
  it('needs a target that was started to be finished', () => {
    expect(missingParts({ ...parts, target: undefined })).toEqual(['Fill in the target, or pick none.'])
    expect(newTaskBody(filled, { ...parts, target: undefined }, ['MON'])).toBeNull()
  })
  it('builds the body in seconds, with the parts as given, only when all is right', () => {
    expect(newTaskBody({ ...filled, id: ' T1 ' }, parts, ['MON'])).toEqual({
      id: 'T1', name: 'First', project: 'MON', priority: 1, duration: 300, active: false,
      constraints: [], merits: [], target: null, script: parts.script,
    })
    expect(newTaskBody({ ...filled, name: '' }, parts, ['MON'])).toBeNull()
    expect(newTaskBody(filled, { ...parts, script: null }, ['MON'])).toBeNull()
  })
})

describe('api', () => {
  const api = (response: object): PortalAdapter => ({ request: vi.fn().mockResolvedValue(response), signedIn: () => true })
  it('reads projects and me', async () => {
    const projects = await fetchProjects(api({ status: 200, available: true, data: { results: [{ code: 'A' }] } }))
    expect(projects).toMatchObject({ ok: true, value: [{ code: 'A' }] })
    expect(await fetchMe(api({ status: 200, available: true, data: { username: 'tim' } }))).toMatchObject({ ok: true })
  })
  it('posts the task to its project', async () => {
    const a = api({ status: 400, available: true, data: { code: ['already exists'] } })
    const result = await createTask(a, { id: 'T1', project: 'MON/x' })
    expect(a.request).toHaveBeenCalledWith('projects/MON%2Fx/tasks/', expect.objectContaining({ method: 'POST' }))
    expect(result).toMatchObject({ ok: false, error: { kind: 'invalid', fields: { id: ['already exists'] } } })
  })
})

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref } from 'vue'

const keycloakFetch = vi.fn()
const status = ref('signedIn')
vi.mock('@/utils/keycloakFetch', () => ({ keycloakFetch }))
vi.mock('@/composables/useKeycloak', () => ({ useKeycloak: () => ({ status }) }))
vi.mock('@/composables/useSites', () => ({ useSites: () => ({}) }))

const api = await import('../features/portal/api')
const { keycloakPortalAdapter } = await import('../composables/usePortalAdapter')

const API = 'https://observe.iag50srv.astro.physik.uni-goettingen.de/api/'
const adapter = keycloakPortalAdapter(API)

// A task as the portal's TaskSerializer sends it (`id` is the code; constraints, merits and the target are flat
// with a `class`; the target's ra and dec are degrees).
const wire = (extra: Record<string, unknown> = {}) => ({
  id: 'M31',
  name: 'Andromeda',
  project: 'galaxies',
  duration: 1800,
  priority: 5.5,
  active: true,
  updated_at: '2026-12-09T20:00:00.123456Z',
  script: { class: 'pyobs.robotic.scripts.LcoDefaultScript', filters: ['V'] },
  constraints: [{ class: 'pyobs.robotic.scheduler.constraints.AirmassConstraint', max_airmass: 2 }],
  merits: [{ class: 'pyobs.robotic.scheduler.merits.PerNightMerit', count: 1 }],
  target: { class: 'pyobs.robotic.scheduler.targets.SiderealTarget', name: 'M31', ra: 10.68, dec: 41.27 },
  ...extra,
})
const ok = (data: unknown, code = 200) => ({ status: code, data, available: typeof data === 'object' && data !== null })

describe('parseTask', () => {
  it('reads a task and keeps the body as it was sent', () => {
    const task = api.parseTask(wire())
    expect(task).toMatchObject({
      id: 'M31',
      name: 'Andromeda',
      project: 'galaxies',
      duration: 1800,
      priority: 5.5,
      active: true,
      updatedAt: Date.parse('2026-12-09T20:00:00.123456Z'),
    })
    expect(task?.target?.name).toBe('M31')
    expect(task?.raw).toEqual(wire())
  })

  it('takes a task without a target', () => {
    expect(api.parseTask(wire({ target: null }))?.target).toBeNull()
  })

  it('rejects what is not a task as the portal sends it', () => {
    for (const bad of [
      null,
      [],
      wire({ id: 7 }),
      wire({ id: '' }),
      wire({ priority: '5' }),
      wire({ duration: null }),
      wire({ active: 'yes' }),
      wire({ constraints: [{ max_airmass: 2 }] }),
      wire({ merits: 'none' }),
      wire({ target: { name: 'M31' } }),
      wire({ project: undefined }),
    ]) {
      expect(api.parseTask(bad)).toBeNull()
    }
  })
})

describe('parseTaskPage', () => {
  it('reads a page and whether there are more', () => {
    const page = api.parseTaskPage({ count: 150, next: 'https://x/api/tasks/?page=2', results: [wire(), wire({ id: 'M33' })] })
    expect(page?.tasks.map((t) => t.id)).toEqual(['M31', 'M33'])
    expect(page?.more).toBe(true)
    expect(api.parseTaskPage({ next: null, results: [] })).toEqual({ tasks: [], more: false })
  })

  it('leaves out a task that does not fit and keeps the rest', () => {
    expect(api.parseTaskPage({ results: [wire({ priority: 'x' }), wire()] })?.tasks).toHaveLength(1)
  })

  it('rejects anything that is not a page', () => {
    expect(api.parseTaskPage([wire()])).toBeNull()
    expect(api.parseTaskPage({})).toBeNull()
  })
})

describe('flattenErrors', () => {
  it('flattens what Django REST framework sends', () => {
    expect(api.flattenErrors({ name: ['Too long.'], non_field_errors: ['A', 'B'] })).toEqual({
      name: ['Too long.'],
      non_field_errors: ['A', 'B'],
    })
    expect(api.flattenErrors({ target: { ra: ['Bad angle.'] }, constraints: [{}, { x: ['y'] }] })).toEqual({
      'target.ra': ['Bad angle.'],
      'constraints.x': ['y'],
    })
    // the portal's own wording for a taken code: `code`, which is `id` everywhere else
    expect(api.flattenErrors({ code: ['task with this code already exists.'] })).toEqual({
      id: ['task with this code already exists.'],
    })
    expect(api.flattenErrors({ detail: 'Nope.' })).toEqual({ detail: ['Nope.'] })
    expect(api.flattenErrors(['Only a list'])).toEqual({ detail: ['Only a list'] })
    expect(api.flattenErrors(null)).toEqual({})
  })
})

describe('requests', () => {
  beforeEach(() => {
    keycloakFetch.mockReset()
    status.value = 'signedIn'
  })

  const url = () => keycloakFetch.mock.calls[0]?.[0] as string
  const opts = () => keycloakFetch.mock.calls[0]?.[1] as { method?: string; body?: unknown; expireOnRejected?: boolean }

  it('reads a task, without signing out on a 401', async () => {
    keycloakFetch.mockResolvedValue(ok(wire()))
    const result = await api.fetchTask(adapter, 'M 31')
    expect(url()).toBe(`${API}tasks/M%2031/`)
    expect(opts().expireOnRejected).toBe(false)
    expect(result.ok && result.value.id).toBe('M31')
  })

  it('lists the tasks of a project, the page, and the inactive ones when asked', async () => {
    keycloakFetch.mockResolvedValue(ok({ results: [], next: null }))
    await api.listTasks(adapter, { project: 'galaxies', all: true, page: 2 })
    expect(url()).toBe(`${API}projects/galaxies/tasks/?all=true&page=2`)
    keycloakFetch.mockClear()
    await api.listTasks(adapter)
    expect(url()).toBe(`${API}tasks/`)
  })

  it('patches only the fields it is given, and only known ones', async () => {
    keycloakFetch.mockResolvedValue(ok(wire({ priority: 7 })))
    const result = await api.patchTask(adapter, 'M31', { priority: 7, active: undefined, script: 'x' } as never)
    expect(opts().method).toBe('PATCH')
    expect(opts().body).toEqual({ priority: 7 })
    expect(result.ok && result.value.priority).toBe(7)
  })

  it('sends a target alone, so constraints and merits stay', async () => {
    keycloakFetch.mockResolvedValue(ok(wire()))
    const target = { class: 'pyobs.robotic.scheduler.targets.SiderealTarget', name: 'M33', ra: 23.46, dec: 30.66 }
    await api.patchTarget(adapter, 'M31', target)
    expect(opts().body).toEqual({ target })
  })

  it('duplicates as an inactive task, with the rest as the portal sent it', async () => {
    const source = api.parseTask(wire())!
    keycloakFetch.mockResolvedValue(ok(wire({ id: 'M31b', name: 'Copy', active: false }), 201))
    const result = await api.duplicateTask(adapter, source, { id: 'M31b', name: 'Copy' })
    expect(url()).toBe(`${API}projects/galaxies/tasks/`)
    expect(opts().method).toBe('POST')
    const body = opts().body as Record<string, unknown>
    expect(body).toMatchObject({ id: 'M31b', name: 'Copy', project: 'galaxies', active: false, priority: 5.5 })
    expect(body.updated_at).toBeUndefined()
    expect(body.constraints).toEqual(source.constraints)
    expect(body.merits).toEqual(source.merits)
    expect(body.target).toEqual(source.target)
    expect(body.script).toEqual(source.script)
    expect(result.ok).toBe(true)
  })

  it('a duplicate can go to another project, with another priority and target', () => {
    const source = api.parseTask(wire())!
    const body = api.duplicateBody(source, { id: 'X', name: 'Y', project: 'other', priority: 1, target: null })
    expect(body).toMatchObject({ project: 'other', priority: 1, target: null, active: false })
  })

  it('does not change the task it copies', () => {
    const source = api.parseTask(wire())!
    api.duplicateBody(source, { id: 'X', name: 'Y' })
    expect(source.raw).toEqual(wire())
  })

  it.each([
    [400, { name: ['Too long.'] }, { kind: 'invalid', fields: { name: ['Too long.'] } }],
    [403, { detail: 'You are not a member of project p.' }, { kind: 'noAccess', message: 'You are not a member of project p.' }],
    [404, { detail: 'Not found.' }, { kind: 'notFound' }],
    [405, { detail: 'Method not allowed.' }, { kind: 'unsupported' }],
    [500, { detail: 'x' }, { kind: 'server', status: 500 }],
  ])('a %i is mapped', async (code, data, error) => {
    keycloakFetch.mockResolvedValue(ok(data, code))
    expect(await api.patchTask(adapter, 'M31', { name: 'x' })).toEqual({ ok: false, error })
  })

  it('counts a 401 as no access while signed in, and as signed out otherwise', async () => {
    keycloakFetch.mockResolvedValue({ status: 401, data: null, available: true })
    expect(await api.fetchTask(adapter, 'M31')).toEqual({ ok: false, error: { kind: 'noAccess', message: '' } })
    status.value = 'signedOut'
    expect(await api.fetchTask(adapter, 'M31')).toEqual({ ok: false, error: { kind: 'signedOut' } })
  })

  it('a read with no answer is a timeout or unavailable, a write is unknown', async () => {
    keycloakFetch.mockResolvedValue({ status: 0, data: null, available: false, timedOut: true })
    expect(await api.fetchTask(adapter, 'M31')).toEqual({ ok: false, error: { kind: 'timeout' } })
    expect(await api.patchTask(adapter, 'M31', { name: 'x' })).toEqual({ ok: false, error: { kind: 'unknown' } })
    keycloakFetch.mockResolvedValue({ status: 0, data: null, available: false })
    expect(await api.fetchTask(adapter, 'M31')).toEqual({ ok: false, error: { kind: 'unavailable' } })
    expect(await api.duplicateTask(adapter, api.parseTask(wire())!, { id: 'a', name: 'b' })).toEqual({
      ok: false,
      error: { kind: 'unknown' },
    })
  })

  it('a write that was accepted but not understood is unknown, a read is unavailable', async () => {
    keycloakFetch.mockResolvedValue(ok({ id: 'M31' }))
    expect(await api.patchTask(adapter, 'M31', { name: 'x' })).toEqual({ ok: false, error: { kind: 'unknown' } })
    expect(await api.fetchTask(adapter, 'M31')).toEqual({ ok: false, error: { kind: 'unavailable' } })
  })

  it('a refused destination is unavailable, nothing sent', async () => {
    keycloakFetch.mockRejectedValue(new Error('Not sending a login token'))
    expect(await api.patchTask(adapter, 'M31', { name: 'x' })).toEqual({ ok: false, error: { kind: 'unavailable' } })
  })
})

describe('target schemas', () => {
  it('keeps the classes whose schema is an object', () => {
    expect(api.parseTargetSchemas({ SiderealTarget: { properties: {} }, Broken: 'x' })).toEqual({ SiderealTarget: { properties: {} } })
    expect(api.parseTargetSchemas([])).toBeNull()
  })
})

describe('patchLists and fetchSchemas', () => {
  beforeEach(() => keycloakFetch.mockReset())
  const entries = [{ class: 'pyobs.robotic.scheduler.constraints.AirmassConstraint', max_airmass: 2 }]
  const sent = () => keycloakFetch.mock.calls[0]?.[1] as { method?: string; body?: Record<string, unknown> }

  it('sends only the list it is given, whole, and never the other one', async () => {
    keycloakFetch.mockResolvedValue(ok(wire()))
    const result = await api.patchLists(adapter, 'M31', { constraints: entries })
    expect(result.ok).toBe(true)
    expect(keycloakFetch.mock.calls[0]?.[0]).toBe(`${API}tasks/M31/`)
    expect(sent().method).toBe('PATCH')
    expect(Object.keys(sent().body ?? {})).toEqual(['constraints'])
    expect(sent().body?.constraints).toEqual(entries)
  })

  it('sends an empty list when the user removed everything, and both when both are given', async () => {
    keycloakFetch.mockResolvedValue(ok(wire()))
    await api.patchLists(adapter, 'M31', { merits: [] })
    expect(sent().body).toEqual({ merits: [] })
    keycloakFetch.mockClear()
    await api.patchLists(adapter, 'M31', { constraints: entries, merits: [] })
    expect(Object.keys(sent().body ?? {}).sort()).toEqual(['constraints', 'merits'])
  })

  it('does not send an entry without a class, or nothing at all', async () => {
    const bad = await api.patchLists(adapter, 'M31', { constraints: [{ max_airmass: 2 } as never] })
    expect(bad).toEqual({ ok: false, error: { kind: 'invalid', fields: { constraints: ['An entry has no class.'] } } })
    const none = await api.patchLists(adapter, 'M31', {})
    expect(none.ok).toBe(false)
    expect(keycloakFetch).not.toHaveBeenCalled()
  })

  it('reads the schemas of a kind, and drops what is not an object', async () => {
    keycloakFetch.mockResolvedValue(ok({ A: { type: 'object' }, B: 'x' }))
    const result = await api.fetchSchemas(adapter, 'constraints')
    expect(keycloakFetch.mock.calls[0]?.[0]).toBe(`${API}schema/constraints/`)
    expect(result).toEqual({ ok: true, value: { A: { type: 'object' } } })
  })
})


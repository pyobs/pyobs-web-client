import { describe, it, expect, vi } from 'vitest'
import type { PortalAdapter } from '../features/portal/adapter'
import { patchScript } from '../features/portal/api'
import {
  canonicalizeClasses,
  describeScriptChanges,
  dumpYaml,
  filterLeaves,
  groupLeaves,
  newScript,
  parseValidation,
  parseYaml,
  placeErrors,
  rowPaths,
  scriptContext,
  scriptLeaves,
  scriptState,
  validateScript,
} from '../features/portal/script'
import { errorKey } from '../features/portal/schemaForm'

import { IMAGING, LOG, tree } from './scriptTreeFixture'

const env = { tree }
const imaging = () => scriptLeaves(tree).find((l) => l.class === IMAGING)!

describe('the script tree', () => {
  it('lists the classes with their path, and skips $polymorphic and $aliases', () => {
    expect(scriptLeaves(tree).map((l) => l.path)).toEqual(['imaging/imaging/ImagingScript', 'utils/log/LogScript'])
    expect(imaging().description).toBe('Take images.')
  })

  it('searches the path and groups by folder', () => {
    const leaves = scriptLeaves(tree)
    expect(filterLeaves(leaves, ' LOG ').map((l) => l.name)).toEqual(['LogScript'])
    expect(filterLeaves(leaves, '')).toHaveLength(2)
    expect(groupLeaves(leaves).map((g) => g.label)).toEqual(['imaging / imaging', 'utils / log'])
  })

  it('rewrites a short class to the real one, nested ones too, without touching the input', () => {
    const input = { class: 'pyobs.robotic.scripts.imaging.ImagingScript', inner: [{ class: 'pyobs.robotic.scripts.imaging.ImagingScript' }, { class: 'other.Thing' }] }
    const out = canonicalizeClasses(tree, input) as typeof input
    expect(out.class).toBe(IMAGING)
    expect(out.inner.map((i) => i.class)).toEqual([IMAGING, 'other.Thing'])
    expect(input.class).toBe('pyobs.robotic.scripts.imaging.ImagingScript')
  })
})

describe('scriptState', () => {
  it('is empty without a script', () => {
    for (const s of [null, undefined, {}]) expect(scriptState(env, s).kind).toBe('empty')
  })

  it('fills the defaults of a known class and takes its short name', () => {
    const state = scriptState(env, { class: 'pyobs.robotic.scripts.imaging.ImagingScript', count: 3 })
    expect(state.kind).toBe('form')
    if (state.kind === 'form') expect(state.value).toEqual({ class: IMAGING, count: 3, filter: 'V', configs: [] })
  })

  it('keeps what it does not understand as it is', () => {
    expect(scriptState(env, { class: 'x.Unknown', a: 1 })).toMatchObject({ kind: 'raw', value: { class: 'x.Unknown', a: 1 } })
    expect(scriptState(env, { a: 1 })).toMatchObject({ kind: 'raw' })
    expect(scriptState(env, 'text')).toMatchObject({ kind: 'raw', value: 'text' })
  })

  it('makes a new script with the defaults', () => {
    expect(newScript(env, imaging())).toEqual({ class: IMAGING, count: 1, filter: 'V', configs: [] })
  })
})

describe('validation', () => {
  it('reads what validate_script/ says', () => {
    expect(parseValidation({ valid: true })).toEqual({ state: 'valid' })
    expect(parseValidation({ valid: false, error: 'bad', errors: [{ loc: ['configs', 0, 'exptime'], msg: 'too small' }, { nope: 1 }] })).toEqual({
      state: 'invalid',
      error: 'bad',
      errors: [{ loc: ['configs', '0', 'exptime'], msg: 'too small' }],
    })
    expect(parseValidation({ valid: false })).toMatchObject({ state: 'invalid', errors: [] })
    expect(parseValidation('x')).toEqual({ state: 'unknown' })
    expect(parseValidation({})).toEqual({ state: 'unknown' })
  })

  it('does not judge on an answer that is no answer', async () => {
    const api = (response: object): PortalAdapter => ({ request: vi.fn().mockResolvedValue(response), signedIn: () => true })
    expect(await validateScript(api({ status: 200, data: { valid: true }, available: true }), {})).toEqual({ state: 'valid' })
    expect(await validateScript(api({ status: 500, data: null, available: false }), {})).toEqual({ state: 'unknown' })
    expect(await validateScript(api({ status: 403, data: { detail: 'no' }, available: true }), {})).toEqual({ state: 'unknown' })
  })
})

describe('errors on the form', () => {
  const leaf = imaging()
  const value = { count: 1, filter: 'V', configs: [{ exptime: 10 }] }
  const rows = rowPaths({ ...leaf.schema, type: 'object' }, scriptContext(env, leaf), value)

  it('has a row for each field, not for the items of a list of objects', () => {
    expect([...rows].sort()).toEqual([errorKey(['configs']), errorKey(['configs', 0, 'exptime']), errorKey(['count']), errorKey(['filter'])].sort())
  })

  it('puts an error on the deepest row of its path and lists the rest', () => {
    const { placed, unplaced } = placeErrors(
      [
        { loc: ['configs', '0', 'exptime'], msg: 'too small' },
        { loc: ['configs', '0'], msg: 'item wrong' },
        { loc: ['count'], msg: 'a' },
        { loc: ['count'], msg: 'b' },
        { loc: ['nowhere'], msg: 'lost' },
        { loc: [], msg: 'whole' },
      ],
      rows,
    )
    expect(placed[errorKey(['configs', 0, 'exptime'])]).toEqual(['too small'])
    expect(placed[errorKey(['configs'])]).toEqual(['item wrong'])
    expect(placed[errorKey(['count'])]).toEqual(['a', 'b'])
    expect(unplaced.map((e) => e.msg)).toEqual(['lost', 'whole'])
  })
})

describe('what a save changes', () => {
  it('has one line per changed value', () => {
    const before = { class: IMAGING, count: 1, filter: 'V', configs: [{ exptime: 10 }] }
    const after = { class: IMAGING, count: 2, filter: 'V', configs: [{ exptime: 20 }] }
    expect(describeScriptChanges(before, after)).toEqual([
      { label: 'Configs → item 1 → Exptime', from: '10', to: '20' },
      { label: 'Count', from: '1', to: '2' },
    ])
  })

  it('says a list of another length once, and a new type as the type', () => {
    expect(describeScriptChanges({ a: [1] }, { a: [1, 2] })).toHaveLength(1)
    expect(describeScriptChanges({ class: 'a.B' }, { class: 'a.C' })).toEqual([{ label: 'Type', from: 'a.B', to: 'a.C' }])
    expect(describeScriptChanges(null, { class: LOG })[0]?.label).toBe('Type')
  })
})

describe('YAML', () => {
  it('goes there and back', () => {
    const script = { class: IMAGING, count: 2, configs: [{ exptime: 1.5 }] }
    const text = dumpYaml(script)
    expect(text).toContain('class: ')
    expect(parseYaml(text)).toEqual({ ok: true, value: script })
  })

  it('says when it is not YAML, and takes an empty text for an empty script', () => {
    expect(parseYaml('a: [1')).toMatchObject({ ok: false })
    expect(parseYaml('')).toEqual({ ok: true, value: {} })
  })
})

describe('patchScript', () => {
  it('sends only the script, and not one without a class', async () => {
    const request = vi.fn().mockResolvedValue({ status: 200, available: true, data: {} })
    const api: PortalAdapter = { request, signedIn: () => true }
    const bad = await patchScript(api, 'T1', { count: 1 })
    expect(bad).toMatchObject({ ok: false, error: { kind: 'invalid' } })
    expect(request).not.toHaveBeenCalled()
    await patchScript(api, 'T1', { class: LOG, message: 'x' })
    expect(request).toHaveBeenCalledWith('tasks/T1/', expect.objectContaining({ method: 'PATCH', body: { script: { class: LOG, message: 'x' } } }))
  })
})

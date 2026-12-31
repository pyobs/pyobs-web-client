import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'
import TargetSection from '../components/portal/TargetSection.vue'
import type { PortalAdapter } from '../features/portal/adapter'
import { estimateDuration, fetchSchemas, patchTarget, type PortalObject } from '../features/portal/api'
import { blankTarget, changedTarget, hasPicker, pickerClassOf, targetFieldsOf, targetTypeLabel } from '../features/portal/targetForm'

const P = 'pyobs.robotic.scheduler.targets.'
const schemas = {
  SiderealTarget: { type: 'object', properties: { name: { type: 'string' }, ra: { type: 'number' }, dec: { type: 'number' } } },
  HelioprojectiveTarget: { type: 'object', properties: { name: { type: 'string' }, tx: { type: 'number' }, ty: { type: 'number' } } },
  DynamicTarget: {
    type: 'object',
    properties: { name: { type: 'string', default: '(dynamic)' }, picker: { $ref: '#/$defs/Picker' } },
    required: ['picker'],
    $defs: { Picker: { type: 'object', properties: {} } },
  },
}
const pickers = {
  CsvPicker: { type: 'object', properties: { csv: { type: 'string' }, name_col: { type: 'string', default: 'name' } }, required: ['csv'] },
}
const sidereal: PortalObject = { class: `${P}SiderealTarget`, name: 'M31', ra: 10.68, dec: 41.27 }

let app: App | null = null
let host: HTMLElement | null = null
afterEach(() => {
  app?.unmount()
  host?.remove()
  app = null
})

function mount(target: PortalObject | null, props: Record<string, unknown> = {}) {
  const current = ref(target)
  const saved: (PortalObject | null)[] = []
  const drafts: (PortalObject | null | undefined)[] = []
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({
    render: () => h(TargetSection, { target: current.value, schemas, pickerSchemas: pickers, onSave: (t: PortalObject | null) => saved.push(t), onDraft: (t: PortalObject | null | undefined) => drafts.push(t), ...props }),
  })
  app.mount(host)
  const q = (selector: string) => host!.querySelector(selector) as HTMLElement
  return { current, saved, drafts, q, el: host }
}
async function choose(select: HTMLElement, value: string) {
  ;(select as HTMLSelectElement).value = value
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await nextTick()
}
async function type(input: HTMLInputElement, text: string) {
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}
async function click(el: Element | null | undefined) {
  ;(el as HTMLElement).click()
  await nextTick()
}

describe('target helpers', () => {
  it('names a picker class the way the portal writes it', () => {
    expect(pickerClassOf('CsvPicker')).toBe(`${P}picker.csvpicker.CsvPicker`)
    expect(targetTypeLabel('HeliocentricPolarTarget')).toBe('Heliocentric Polar')
    expect(blankTarget('SiderealTarget')).toEqual({ class: `${P}SiderealTarget`, name: '' })
  })
  it('knows a target with a picker', () => {
    expect(hasPicker(schemas.DynamicTarget)).toBe(true)
    expect(hasPicker(schemas.SiderealTarget)).toBe(false)
    expect(targetFieldsOf(`${P}DynamicTarget`, schemas.DynamicTarget)).toBeNull()
  })
  it('sends every field of a new target', () => {
    const fields = targetFieldsOf(`${P}HelioprojectiveTarget`, schemas.HelioprojectiveTarget)!
    const blank = blankTarget('HelioprojectiveTarget')
    expect(changedTarget(blank, fields, { name: '', tx: '', ty: '' })).toBeNull()
    expect(changedTarget(blank, fields, { name: 'Sun', tx: '0', ty: '5' }, true)).toEqual({ ...blank, name: 'Sun', tx: 0, ty: 5 })
  })
})

describe('TargetSection', () => {
  it('shows the plain form of the current class and has nothing to save', () => {
    const { q } = mount(sidereal)
    expect((q('[data-testid="target-class"]') as HTMLSelectElement).value).toBe('SiderealTarget')
    expect(q('[data-testid="portal-target-form"]')).not.toBeNull()
    expect((q('[data-testid="portal-target-save"]') as HTMLButtonElement).disabled).toBe(true)
  })

  it('starts a blank target of another class, sends it when filled in, with the change of class in the confirmation', async () => {
    const { q, saved, el } = mount(sidereal)
    await choose(q('[data-testid="target-class"]'), 'HelioprojectiveTarget')
    expect((q('[data-testid="portal-target-save"]') as HTMLButtonElement).disabled).toBe(true)
    await type(el.querySelector('[data-testid="target-name"]') as HTMLInputElement, 'Sun')
    await type(el.querySelector('[data-testid="target-tx"]') as HTMLInputElement, '0')
    await type(el.querySelector('[data-testid="target-ty"]') as HTMLInputElement, '5')
    await click(q('[data-testid="portal-target-save"]'))
    expect(q('[data-testid="portal-confirm"]').textContent).toContain('Sidereal')
    await click(q('[data-testid="portal-confirm-yes"]'))
    expect(saved).toEqual([{ class: `${P}HelioprojectiveTarget`, name: 'Sun', tx: 0, ty: 5 }])
  })

  it('goes back to the current class when it is picked again', async () => {
    const { q } = mount(sidereal)
    await choose(q('[data-testid="target-class"]'), 'HelioprojectiveTarget')
    await choose(q('[data-testid="target-class"]'), 'SiderealTarget')
    expect(q('[data-testid="target-ra"]')).not.toBeNull()
  })

  it('takes the target away only after a confirmation', async () => {
    const { q, saved } = mount(sidereal)
    await choose(q('[data-testid="target-class"]'), '__none__')
    expect(saved).toEqual([])
    expect(q('[data-testid="portal-confirm"]').textContent).toContain('SiderealTarget')
    await click(q('[data-testid="portal-confirm-yes"]'))
    expect(saved).toEqual([null])
  })

  it('has no way to pick none for an account that needs a target', () => {
    const { q } = mount(null, { required: true })
    expect(q('[data-testid="target-class"] option[value="__none__"]')).toBeNull()
    expect(q('[data-testid="portal-target-section"]').textContent).toContain('A target is required')
  })

  it('offers a target to a task without one', async () => {
    const { q, el } = mount(null)
    expect((q('[data-testid="target-class"]') as HTMLSelectElement).value).toBe('__none__')
    await choose(q('[data-testid="target-class"]'), 'SiderealTarget')
    expect(el.querySelector('[data-testid="target-ra"]')).not.toBeNull()
  })

  it('keeps a class the portal does not know', () => {
    const { q } = mount({ class: `${P}OddTarget`, name: 'x' })
    expect(q('[data-testid="target-unknown"]')).not.toBeNull()
  })

  it('takes the new target when the portal gives one', async () => {
    const { q, current } = mount(sidereal)
    await choose(q('[data-testid="target-class"]'), 'HelioprojectiveTarget')
    current.value = { class: `${P}HelioprojectiveTarget`, name: 'Sun', tx: 0, ty: 5 }
    await nextTick()
    expect((q('[data-testid="target-class"]') as HTMLSelectElement).value).toBe('HelioprojectiveTarget')
    expect((q('[data-testid="target-name"]') as HTMLInputElement).value).toBe('Sun')
  })
})

describe('TargetSection as a draft (a task not made yet)', () => {
  it('says none at the start, undefined while a target is not filled in, the target when it is, and has no save', async () => {
    const { q, drafts, el } = mount(null, { live: true })
    expect(drafts.at(-1)).toBeNull()
    await choose(q('[data-testid="target-class"]'), 'SiderealTarget')
    expect(drafts.at(-1)).toBeUndefined()
    expect(q('[data-testid="portal-target-save"]')).toBeNull()
    await type(el.querySelector('[data-testid="target-name"]') as HTMLInputElement, 'M31')
    await type(el.querySelector('[data-testid="target-ra"]') as HTMLInputElement, '10')
    await type(el.querySelector('[data-testid="target-dec"]') as HTMLInputElement, '41')
    expect(drafts.at(-1)).toEqual({ class: `${P}SiderealTarget`, name: 'M31', ra: 10, dec: 41 })
    await choose(q('[data-testid="target-class"]'), '__none__')
    expect(drafts.at(-1)).toBeNull()
  })
  it('is not complete without a target when one is required', () => {
    const { drafts } = mount(null, { live: true, required: true })
    expect(drafts.at(-1)).toBeUndefined()
  })
})

describe('the dynamic target', () => {
  it('needs a picker, shows its form and sends the picker with the class the portal uses', async () => {
    const { q, saved, el } = mount(sidereal)
    await choose(q('[data-testid="target-class"]'), 'DynamicTarget')
    expect((q('[data-testid="portal-target-schema-save"]') as HTMLButtonElement).disabled).toBe(true)
    await choose(q('[data-testid="target-picker"]'), 'CsvPicker')
    await type(el.querySelector('[data-testid="schema-field-csv"] input') as HTMLInputElement, 'list.csv')
    await click(q('[data-testid="portal-target-schema-save"]'))
    expect(q('[data-testid="portal-confirm"]').textContent).toContain('Type')
    await click(q('[data-testid="portal-confirm-yes"]'))
    expect(saved).toEqual([{ class: `${P}DynamicTarget`, name: '(dynamic)', picker: { class: `${P}picker.csvpicker.CsvPicker`, csv: 'list.csv', name_col: 'name' } }])
  })

  it('shows the picker of a stored dynamic target and saves only after a change', async () => {
    const stored = { class: `${P}DynamicTarget`, name: 'Pick', picker: { class: `${P}picker.csvpicker.CsvPicker`, csv: 'a.csv', name_col: 'name' } }
    const { q, saved, el } = mount(stored)
    expect((q('[data-testid="target-picker"]') as HTMLSelectElement).value).toBe('CsvPicker')
    expect((el.querySelector('[data-testid="schema-field-csv"] input') as HTMLInputElement).value).toBe('a.csv')
    expect((q('[data-testid="portal-target-schema-save"]') as HTMLButtonElement).disabled).toBe(true)
    await type(el.querySelector('[data-testid="schema-field-csv"] input') as HTMLInputElement, 'b.csv')
    await click(q('[data-testid="portal-target-schema-save"]'))
    await click(q('[data-testid="portal-confirm-yes"]'))
    expect(saved[0]).toMatchObject({ picker: { csv: 'b.csv' }, name: 'Pick' })
  })
})

describe('api: targets, pickers and estimate', () => {
  const api = (response: object): PortalAdapter => ({ request: vi.fn().mockResolvedValue(response), signedIn: () => true })
  it('takes the target away with null', async () => {
    const a = api({ status: 200, available: true, data: {} })
    await patchTarget(a, 'T1', null)
    expect(a.request).toHaveBeenCalledWith('tasks/T1/', expect.objectContaining({ method: 'PATCH', body: { target: null } }))
  })
  it('hands back a task without a target when the portal still answers with the removed one', async () => {
    const old = { class: 'pyobs.robotic.scheduler.targets.SiderealTarget', name: 'Old', ra: 10, dec: 20 }
    const body = { id: 'T1', name: 'T', project: 'p', duration: 60, priority: 1, active: false, script: {}, constraints: [], merits: [], target: old }
    const removed = await patchTarget(api({ status: 200, available: true, data: body }), 'T1', null)
    expect(removed.ok && removed.value.target).toBeNull()
    expect(removed.ok && removed.value.raw.target).toBeNull()
    // A replacement keeps what the portal answered.
    const replaced = await patchTarget(api({ status: 200, available: true, data: body }), 'T1', old)
    expect(replaced.ok && replaced.value.target).toEqual(old)
  })
  it('reads the picker schemas', async () => {
    expect(await fetchSchemas(api({ status: 200, available: true, data: pickers }), 'pickers')).toEqual({ ok: true, value: pickers })
  })
  it('reads an estimate and the reason when there is none', async () => {
    expect(await estimateDuration(api({ status: 200, available: true, data: { duration: 120 } }), {})).toEqual({ ok: true, value: { seconds: 120, message: '' } })
    expect(await estimateDuration(api({ status: 200, available: true, data: { error: 'bad script' } }), {})).toEqual({ ok: true, value: { seconds: null, message: 'bad script' } })
    expect(await estimateDuration(api({ status: 200, available: true, data: { nope: 1 } }), {})).toMatchObject({ ok: false })
  })

  it('says whether something would be lost: a field typed in, another type picked', async () => {
    const unsaved: boolean[] = []
    const { q, el } = mount(sidereal, { onUnsaved: (is: boolean) => unsaved.push(is) })
    expect(unsaved).toEqual([false])
    const input = [...el.querySelectorAll('input')].find((i) => i.value === 'M31')!
    await type(input, 'M32')
    expect(unsaved.at(-1)).toBe(true)
    await type(input, 'M31')
    expect(unsaved.at(-1)).toBe(false)
    await choose(q('[data-testid="target-class"]'), 'DynamicTarget')
    expect(unsaved.at(-1)).toBe(true)
    await choose(q('[data-testid="target-class"]'), 'SiderealTarget')
    expect(unsaved.at(-1)).toBe(false)
  })

  it('keeps what was typed when the same target comes again, and takes another one', async () => {
    const { current, el } = mount(sidereal)
    const input = [...el.querySelectorAll('input')].find((i) => i.value === 'M31')!
    await type(input, 'M31 core')
    current.value = { ...sidereal }
    await nextTick()
    await nextTick()
    expect(input.value).toBe('M31 core')
    current.value = { ...sidereal, name: 'M33' }
    await nextTick()
    await nextTick()
    expect(input.value).toBe('M33')
  })
})

import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'
import SchemaForm from '../components/portal/SchemaForm.vue'
import type { Candidate, Schema } from '../features/portal/schemaForm'

// Mounts the form with a value kept outside, like a screen would, without a test library (none is in the repo).
let app: App | null = null
let host: HTMLElement | null = null
afterEach(() => {
  app?.unmount()
  host?.remove()
  app = null
  host = null
})

function mount(schema: Schema, initial: Record<string, unknown>, props: Record<string, unknown> = {}) {
  const value = ref<Record<string, unknown>>(initial)
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({
    render: () =>
      h(SchemaForm, {
        schema,
        modelValue: value.value,
        'onUpdate:modelValue': (v: Record<string, unknown>) => (value.value = v),
        ...props,
      }),
  })
  app.mount(host)
  return { value, el: host }
}

async function type(input: HTMLInputElement | HTMLTextAreaElement, text: string) {
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}

async function choose(select: HTMLSelectElement, index: number) {
  select.selectedIndex = index
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await nextTick()
}

async function click(el: Element | null | undefined) {
  ;(el as HTMLElement).click()
  await nextTick()
}

const field = (el: HTMLElement, name: string) => el.querySelector(`[data-testid="schema-field-${name}"]`) as HTMLElement

describe('SchemaForm', () => {
  it('shows scalar fields and writes edits back, keeping the rest', async () => {
    const schema: Schema = {
      type: 'object',
      properties: {
        name: { type: 'string' },
        max_airmass: { type: 'number', minimum: 1 },
        on: { type: 'boolean', description: 'Switched on' },
        mode: { enum: ['a', 'b'] },
      },
    }
    const { value, el } = mount(schema, { name: 'x', max_airmass: 2, on: false, mode: 'a', extra: 5 })
    expect(el.textContent).toContain('Max Airmass')
    expect(el.textContent).toContain('Switched on')

    await type(field(el, 'name').querySelector('input')!, 'y')
    expect(value.value).toMatchObject({ name: 'y', max_airmass: 2, extra: 5 })

    await type(field(el, 'max_airmass').querySelector('input')!, '2.5')
    expect(value.value.max_airmass).toBe(2.5)

    await click(field(el, 'on').querySelector('input'))
    expect(value.value.on).toBe(true)

    await choose(field(el, 'mode').querySelector('select')!, 1)
    expect(value.value.mode).toBe('b')
  })

  it('lets a number be cleared and retyped, empty is 0', async () => {
    const { value, el } = mount({ type: 'object', properties: { n: { type: 'integer' } } }, { n: 4 })
    const input = field(el, 'n').querySelector('input')!
    await type(input, '')
    expect(value.value.n).toBe(0)
    expect(input.value).toBe('')
    await type(input, '7.9')
    expect(value.value.n).toBe(7)
  })

  it('keeps a nullable field null until its box is ticked, and brings the value back', async () => {
    const schema: Schema = {
      type: 'object',
      properties: { filter: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'Optical filter' } },
    }
    const { value, el } = mount(schema, {})
    expect(value.value).toEqual({})
    const box = () => field(el, 'filter').querySelector('input[type="checkbox"]') as HTMLInputElement
    expect(box().checked).toBe(false)
    expect(field(el, 'filter').querySelector('input[type="text"]')).toBeNull()

    await click(box())
    expect(value.value.filter).toBe('')
    await type(field(el, 'filter').querySelector('input[type="text"]')!, 'V')
    expect(value.value.filter).toBe('V')

    await click(box())
    expect(value.value.filter).toBeNull()
    await click(box())
    expect(value.value.filter).toBe('V')
  })

  it('adds and removes list items', async () => {
    const schema: Schema = {
      type: 'object',
      properties: { exptimes: { type: 'array', items: { type: 'number', default: 1 } } },
    }
    const { value, el } = mount(schema, { exptimes: [5] })
    const f = field(el, 'exptimes')
    await click([...f.querySelectorAll('button')].find((b) => b.textContent?.includes('Add')))
    expect(value.value.exptimes).toEqual([5, 1])
    await click(f.querySelector('button[aria-label="Remove"]'))
    expect(value.value.exptimes).toEqual([1])
  })

  it('edits a tuple element by element', async () => {
    const schema: Schema = {
      type: 'object',
      properties: { binning: { type: 'array', prefixItems: [{ type: 'integer' }, { type: 'integer' }] } },
    }
    const { value, el } = mount(schema, { binning: [1, 1] })
    expect(field(el, 'binning').querySelectorAll('input').length).toBe(2)
    expect(field(el, 'binning').querySelector('button')).toBeNull()
    await type(field(el, 'binning').querySelectorAll('input')[1]!, '2')
    expect(value.value.binning).toEqual([1, 2])
  })

  it('edits a map with named rows, drops unnamed ones and flags a double name', async () => {
    const schema: Schema = {
      type: 'object',
      properties: { cases: { type: 'object', additionalProperties: { type: 'string' } } },
    }
    const { value, el } = mount(schema, { cases: { a: 'x' } })
    const f = field(el, 'cases')
    await click([...f.querySelectorAll('button')].find((b) => b.textContent?.includes('Add')))
    expect(value.value.cases).toEqual({ a: 'x' })
    const names = () => [...f.querySelectorAll('input[aria-label="Name"]')] as HTMLInputElement[]
    await type(names()[1]!, 'b')
    expect(value.value.cases).toEqual({ a: 'x', b: '' })
    await type(names()[1]!, 'a')
    expect(f.textContent).toContain('is there twice')
    expect(names()[1]!.classList.contains('is-invalid')).toBe(true)
  })

  describe('polymorphic', () => {
    const a: Candidate = { class: 'pkg.A', title: 'Alpha', schema: { type: 'object', properties: { n: { type: 'integer', default: 2 } } } }
    const b: Candidate = { class: 'pkg.B', title: 'Beta', schema: { type: 'object', properties: { m: { type: 'number' } } } }
    const schema = (extra: Record<string, unknown> = {}): Schema => ({
      type: 'object',
      properties: { script: { 'x-pyobs-polymorphic': { base: 'Script', ...extra } } },
    })
    const polymorphic = { Script: [a, b] }

    it('starts with the first class and swaps the form when the class changes', async () => {
      const { value, el } = mount(schema(), {}, { polymorphic })
      expect(value.value.script).toBeUndefined() // shown normalized, written on the first edit
      const select = field(el, 'script').querySelector('select')!
      expect(select.value).toBe('pkg.A')
      await type(field(el, 'script').querySelector('input')!, '5')
      expect(value.value.script).toEqual({ class: 'pkg.A', n: 5 })

      await choose(select, 1)
      expect(value.value.script).toEqual({ class: 'pkg.B', m: 0 })
      expect(field(el, 'script').textContent).toContain('M')
    })

    it('an optional field is unset until a class is picked, and can be unset again', async () => {
      const { value, el } = mount(schema({ container: 'optional' }), { script: null }, { polymorphic })
      const select = field(el, 'script').querySelector('select')!
      expect(select.value).toBe('')
      await choose(select, 1)
      expect(value.value.script).toMatchObject({ class: 'pkg.A' })
      await choose(select, 0)
      expect(value.value.script).toBeNull()
    })

    it('shows a stored class it does not know as JSON and keeps it', async () => {
      const stored = { class: 'gone.Script', x: 1 }
      const { value, el } = mount(schema(), { script: stored }, { polymorphic })
      expect(field(el, 'script').querySelector('textarea')?.value).toContain('gone.Script')
      expect(value.value.script).toEqual(stored)
    })
  })

  it('keeps a value of the wrong type as it is and says so', async () => {
    const { value, el } = mount({ type: 'object', properties: { n: { type: 'number' } } }, { n: 'abc' })
    expect(field(el, 'n').textContent).toContain("doesn't match")
    expect(value.value.n).toBe('abc')
  })

  it('lists the modules of a module reference, flags a stored unknown one and takes free text without the list', async () => {
    const schema: Schema = {
      type: 'object',
      properties: { camera: { type: 'string', 'x-pyobs-module-ref': { interfaces: ['ICamera'] } } },
    }
    const moduleRefs = { available: true, options: { ICamera: ['cam1', 'cam2'] } }
    const { value, el } = mount(schema, { camera: 'old' }, { moduleRefs })
    const select = field(el, 'camera').querySelector('select')!
    expect([...select.options].map((o) => o.textContent)).toEqual(['', 'old (unknown module)', 'cam1', 'cam2'])
    expect(select.value).toBe('old')
    await choose(select, 2)
    expect(value.value.camera).toBe('cam1')
  })

  it('does not show or change ignored fields', async () => {
    const schema: Schema = { type: 'object', properties: { class: { type: 'string' }, name: { type: 'string' } } }
    const { value, el } = mount(schema, { class: 'pkg.T', name: 'x' }, { ignored: ['class'] })
    expect(field(el, 'class')).toBeNull()
    await type(field(el, 'name').querySelector('input')!, 'y')
    expect(value.value).toEqual({ class: 'pkg.T', name: 'y' })
  })
})

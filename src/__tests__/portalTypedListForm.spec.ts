import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'
import TypedListForm from '../components/portal/TypedListForm.vue'
import type { PortalObject } from '../features/portal/api'
import { CONSTRAINT_PREFIX as C } from '../features/portal/typedList'

const schemas = {
  AirmassConstraint: { type: 'object', properties: { max_airmass: { type: 'number', default: 2 } } },
  MoonConstraint: { type: 'object', properties: { min_distance: { type: 'number', default: 30 } } },
}
const airmass = (n = 1.5): PortalObject => ({ class: `${C}AirmassConstraint`, max_airmass: n })

let app: App | null = null
let host: HTMLElement | null = null
afterEach(() => {
  app?.unmount()
  host?.remove()
  app = null
})

function mount(entries: PortalObject[], props: Record<string, unknown> = {}) {
  const list = ref(entries)
  const saved: PortalObject[][] = []
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({
    render: () =>
      h(TypedListForm, {
        title: 'Constraints',
        prefix: C,
        entries: list.value,
        schemas,
        testid: 'list',
        onSave: (e: PortalObject[]) => saved.push(e),
        ...props,
      }),
  })
  app.mount(host)
  const q = (selector: string) => host!.querySelector(selector) as HTMLElement
  return { list, saved, q, el: host }
}

async function click(el: Element | null | undefined) {
  ;(el as HTMLElement).click()
  await nextTick()
}
async function type(input: HTMLInputElement, text: string) {
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}

describe('TypedListForm', () => {
  it('has nothing to save until something changed', () => {
    const { q } = mount([airmass()])
    expect((q('[data-testid="list-save"]') as HTMLButtonElement).disabled).toBe(true)
  })

  it('lists the changes, sends the whole list on confirm and nothing before', async () => {
    const { q, saved, el } = mount([airmass(), { class: `${C}MoonConstraint`, min_distance: 10 }])
    await type(el.querySelector('[data-testid="schema-field-max_airmass"] input')!, '2.5')
    await click(q('[data-testid="list-save"]'))
    expect(saved).toEqual([])
    expect(q('[data-testid="portal-confirm"]').textContent).toContain('AirmassConstraint: Max Airmass: 1.5 → 2.5')
    await click(q('[data-testid="portal-confirm-yes"]'))
    expect(saved).toEqual([[airmass(2.5), { class: `${C}MoonConstraint`, min_distance: 10 }]])
  })

  it('adds a type that is not there yet, with its defaults, and removes one', async () => {
    const { q, saved, el } = mount([airmass()])
    const select = q('select') as HTMLSelectElement
    expect([...select.options].map((o) => o.textContent)).toEqual(['MoonConstraint'])
    await click(q('[data-testid="list-add"]'))
    expect(el.querySelectorAll('[data-testid="list-entry"]').length).toBe(2)
    expect(q('select')).toBeNull()
    await click(el.querySelector('button[aria-label="Remove AirmassConstraint"]'))
    await click(q('[data-testid="list-save"]'))
    await click(q('[data-testid="portal-confirm-yes"]'))
    expect(saved).toEqual([[{ class: `${C}MoonConstraint`, min_distance: 30 }]])
  })

  it('can send an empty list', async () => {
    const { q, saved, el } = mount([airmass()])
    await click(el.querySelector('button[aria-label="Remove AirmassConstraint"]'))
    await click(q('[data-testid="list-save"]'))
    await click(q('[data-testid="portal-confirm-yes"]'))
    expect(saved).toEqual([[]])
  })

  it('keeps an unknown type as it is, and sends it back', async () => {
    const stored = { class: `${C}GoneConstraint`, x: 1 }
    const { q, saved, el } = mount([stored, airmass()])
    expect(el.textContent).toContain('Unknown type')
    await type(el.querySelector('[data-testid="schema-field-max_airmass"] input')!, '3')
    await click(q('[data-testid="list-save"]'))
    await click(q('[data-testid="portal-confirm-yes"]'))
    expect(saved[0]).toEqual([stored, airmass(3)])
  })

  it('is not dirty because the form fills a default in', () => {
    const { q } = mount([{ class: `${C}AirmassConstraint` }])
    expect((q('[data-testid="list-save"]') as HTMLButtonElement).disabled).toBe(true)
  })

  it('takes a new list from the portal, but keeps what was typed when the list is the same', async () => {
    const { q, list, el } = mount([airmass()])
    const input = () => el.querySelector('[data-testid="schema-field-max_airmass"] input') as HTMLInputElement
    await type(input(), '4')
    list.value = [airmass()]
    await nextTick()
    expect(input().value).toBe('4')
    list.value = [airmass(1.2)]
    await nextTick()
    await nextTick()
    expect(input().value).toBe('1.2')
    expect((q('[data-testid="list-save"]') as HTMLButtonElement).disabled).toBe(true)
  })

  it('closes the confirmation when something is typed again, and warns for an active task', async () => {
    const { q, el } = mount([airmass()], { active: true })
    const input = () => el.querySelector('[data-testid="schema-field-max_airmass"] input') as HTMLInputElement
    await type(input(), '2')
    await click(q('[data-testid="list-save"]'))
    expect(q('[data-testid="portal-confirm"]').textContent).toContain('This task is active')
    await type(input(), '2.2')
    expect(q('[data-testid="portal-confirm"]')).toBeNull()
  })

  it('adds a missing required entry as something to save, locks its type and tightens its field', async () => {
    const lim = { class: `${C}AirmassConstraint`, max_airmass: 1.5 }
    const { q, saved, el } = mount([{ class: `${C}MoonConstraint`, min_distance: 10 }], {
      required: [lim],
      locked: ['AirmassConstraint'],
      bounds: { AirmassConstraint: { max_airmass: ['max', 1.5] } },
    })
    expect(q('[data-testid="list-added"]').textContent).toContain('AirmassConstraint')
    expect(q('[data-testid="list-locked"]')).not.toBeNull()
    expect(el.querySelectorAll('[aria-label^="Remove"]')).toHaveLength(1)
    expect((el.querySelector('[data-testid="schema-field-max_airmass"] input') as HTMLInputElement).max).toBe('1.5')
    const save = q('[data-testid="list-save"]') as HTMLButtonElement
    expect(save.disabled).toBe(false)
    await click(save)
    await click(q('[data-testid="portal-confirm-yes"]'))
    expect(saved[0]?.map((e) => e.class.split('.').pop())).toEqual(['MoonConstraint', 'AirmassConstraint'])
  })

  it('has no note and nothing to save when the required entry is there', () => {
    const { q } = mount([airmass(1.2)], { required: [airmass(1.5)], locked: ['AirmassConstraint'] })
    expect(q('[data-testid="list-added"]')).toBeNull()
    expect((q('[data-testid="list-save"]') as HTMLButtonElement).disabled).toBe(true)
  })

  it('says why a type is unknown to a restricted account', () => {
    const { el } = mount([{ class: `${C}ForbiddenConstraint` }], { unknownMessage: 'not allowed for your account; remove before saving' })
    expect(el.textContent).toContain('ForbiddenConstraint: not allowed for your account; remove before saving')
  })

  it('says whether something would be lost, and an entry it added itself does not count', async () => {
    const unsaved: boolean[] = []
    const { q, el, list } = mount([], { required: [airmass(1.5)], onUnsaved: (is: boolean) => unsaved.push(is) })
    // The required entry can be saved, but the user has done nothing.
    expect((q('[data-testid="list-save"]') as HTMLButtonElement).disabled).toBe(false)
    expect(unsaved).toEqual([false])
    const input = el.querySelector('[data-testid="schema-field-max_airmass"] input') as HTMLInputElement
    await type(input, '1.7')
    expect(unsaved).toEqual([false, true])
    list.value = [airmass(1.7)]
    await nextTick()
    await nextTick()
    expect(unsaved.at(-1)).toBe(false)
  })
})

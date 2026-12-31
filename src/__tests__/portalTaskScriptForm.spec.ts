import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'
import TaskScriptForm from '../components/portal/TaskScriptForm.vue'
import type { Validation } from '../features/portal/script'
import { IMAGING, LOG, tree } from './scriptTreeFixture'

const stored = { class: IMAGING, count: 2, filter: 'V', configs: [{ exptime: 10 }] }

let app: App | null = null
let host: HTMLElement | null = null
afterEach(() => {
  app?.unmount()
  host?.remove()
  app = null
})

const later = () => new Promise((r) => setTimeout(r, 10))

function mount(script: unknown, validate: (s: Record<string, unknown>) => Promise<Validation> = async () => ({ state: 'valid' }), props: Record<string, unknown> = {}) {
  const current = ref(script)
  const saved: Record<string, unknown>[] = []
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({
    render: () =>
      h(TaskScriptForm, {
        script: current.value,
        tree,
        validate,
        testid: 's',
        debounceMs: 0,
        onSave: (s: Record<string, unknown>) => saved.push(s),
        ...props,
      }),
  })
  app.mount(host)
  const q = (selector: string) => host!.querySelector(selector) as HTMLElement
  return { current, saved, q, el: host }
}

async function click(el: Element | null | undefined) {
  ;(el as HTMLElement).click()
  await nextTick()
}
async function type(input: HTMLInputElement | HTMLTextAreaElement, text: string) {
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}
const field = (el: HTMLElement, name: string) => el.querySelector(`[data-testid="schema-field-${name}"] input`) as HTMLInputElement

describe('TaskScriptForm', () => {
  it('shows the form of a known script and has nothing to save until something changed', async () => {
    const { q, el } = mount(stored)
    await later()
    expect(q('[data-testid="s-class"]').textContent).toBe('ImagingScript')
    expect(field(el, 'count').value).toBe('2')
    expect(q('[data-testid="s-status"]').textContent).toBe('Valid.')
    expect((q('[data-testid="s-save"]') as HTMLButtonElement).disabled).toBe(true)
    expect(q('[data-testid="s-yaml"]').textContent).toContain('filter: V')
  })

  it('lists the changes and sends the whole script on confirm, nothing before', async () => {
    const { q, saved, el } = mount(stored)
    await later()
    await type(field(el, 'count'), '5')
    await later()
    await click(q('[data-testid="s-save"]'))
    expect(q('[data-testid="portal-confirm"]').textContent).toContain('Count')
    expect(saved).toEqual([])
    await click(q('[data-testid="portal-confirm-yes"]'))
    expect(saved).toEqual([{ class: IMAGING, count: 5, filter: 'V', configs: [{ exptime: 10 }] }])
  })

  it('does not send a script the portal calls invalid, and says where', async () => {
    const validate = async (): Promise<Validation> => ({
      state: 'invalid',
      error: '2 field(s) need attention',
      errors: [
        { loc: ['count'], msg: 'Input should be at least 1' },
        { loc: ['elsewhere'], msg: 'Not on the form' },
      ],
    })
    const { q, el } = mount(stored, validate)
    await later()
    await type(field(el, 'count'), '0')
    await later()
    expect(el.querySelector('[data-testid="schema-field-count"] [data-testid="schema-field-error"]')?.textContent).toBe('Input should be at least 1')
    expect(q('[data-testid="s-unplaced"]').textContent).toContain('Elsewhere: Not on the form')
    expect(q('[data-testid="s-status"]').textContent).toBe('2 field(s) need attention')
    expect((q('[data-testid="s-save"]') as HTMLButtonElement).disabled).toBe(true)
  })

  it('sends a script the portal can not judge', async () => {
    const { q, saved, el } = mount(stored, async () => ({ state: 'unknown' }))
    await later()
    await type(field(el, 'count'), '3')
    await later()
    await click(q('[data-testid="s-save"]'))
    await click(q('[data-testid="portal-confirm-yes"]'))
    expect(saved).toHaveLength(1)
  })

  it('has no save while the portal has not answered for the current values', async () => {
    const validate = vi.fn(() => new Promise<Validation>(() => {}))
    const { q, el } = mount(stored, validate)
    await later()
    await type(field(el, 'count'), '3')
    await later()
    expect(q('[data-testid="s-status"]').textContent).toBe('Checking…')
    expect((q('[data-testid="s-save"]') as HTMLButtonElement).disabled).toBe(true)
  })

  it('picks a class for a task without a script, with the defaults of its fields', async () => {
    const { q, saved, el } = mount({})
    await later()
    expect(el.querySelectorAll('[data-testid="s-pick"]')).toHaveLength(2)
    await type(q('[data-testid="s-search"]') as HTMLInputElement, 'log')
    expect(el.querySelectorAll('[data-testid="s-pick"]')).toHaveLength(1)
    await click(q('[data-testid="s-pick"]'))
    await later()
    expect(q('[data-testid="s-class"]').textContent).toBe('LogScript')
    await click(q('[data-testid="s-save"]'))
    await click(q('[data-testid="portal-confirm-yes"]'))
    expect(saved).toEqual([{ class: LOG, message: '' }])
  })

  it('goes back to the picker after a confirmed removal, and discard brings the script back', async () => {
    const { q, el } = mount(stored)
    await later()
    await click(q('[data-testid="s-clear"]'))
    await click(q('[data-testid="s-clear-yes"]'))
    expect(q('[data-testid="s-search"]')).not.toBeNull()
    expect((q('[data-testid="s-save"]') as HTMLButtonElement).disabled).toBe(true)
    await click(q('[data-testid="s-discard"]'))
    await later()
    expect(field(el, 'count').value).toBe('2')
  })

  it('keeps a script it does not know as YAML, and sends the edited text', async () => {
    const { q, saved } = mount({ class: 'other.Package.Thing', a: 1 })
    await later()
    expect(q('[data-testid="s-raw-note"]').textContent).toContain('other.Package.Thing')
    expect((q('[data-testid="s-yaml-edit"]') as HTMLTextAreaElement).value).toContain('a: 1')
    expect((q('[data-testid="s-save"]') as HTMLButtonElement).disabled).toBe(true)
    await type(q('[data-testid="s-yaml-edit"]') as HTMLTextAreaElement, 'class: other.Package.Thing\na: 2\n')
    await click(q('[data-testid="s-save"]'))
    await click(q('[data-testid="portal-confirm-yes"]'))
    expect(saved).toEqual([{ class: 'other.Package.Thing', a: 2 }])
  })

  it('does not save YAML that is not YAML, and moves to the form once the class is known', async () => {
    const { q, el } = mount({ a: 1 })
    await later()
    await type(q('[data-testid="s-yaml-edit"]') as HTMLTextAreaElement, 'a: [1')
    expect((q('[data-testid="s-save"]') as HTMLButtonElement).disabled).toBe(true)
    await type(q('[data-testid="s-yaml-edit"]') as HTMLTextAreaElement, `class: ${LOG}\nmessage: hi\n`)
    await click(q('[data-testid="s-use-form"]'))
    await later()
    expect(q('[data-testid="s-class"]').textContent).toBe('LogScript')
    expect((el.querySelector('[data-testid="schema-field-message"] input') as HTMLInputElement).value).toBe('hi')
  })

  it('keeps what was typed when the same script comes again, and takes a different one', async () => {
    const { q, el, current } = mount(stored)
    await later()
    await type(field(el, 'count'), '7')
    current.value = { ...stored }
    await later()
    expect(field(el, 'count').value).toBe('7')
    current.value = { ...stored, count: 9 }
    await later()
    expect(field(el, 'count').value).toBe('9')
    expect(q('[data-testid="s-discard"]')).toBeNull()
  })

  it('says when the script was edited, and not for the script as it was read', async () => {
    const edits: Record<string, unknown>[] = []
    const { el } = mount(stored, undefined, { onEdit: (s: Record<string, unknown>) => edits.push(s) })
    await later()
    expect(edits).toEqual([])
    await type(field(el, 'count'), '6')
    await later()
    expect(edits).toEqual([{ class: IMAGING, count: 6, filter: 'V', configs: [{ exptime: 10 }] }])
  })

  it('warns about an active task in the confirmation', async () => {
    const { q, el } = mount(stored, undefined, { active: true })
    await later()
    await type(field(el, 'count'), '4')
    await later()
    await click(q('[data-testid="s-save"]'))
    expect(q('[data-testid="portal-confirm"]').textContent).toContain('This task is active')
  })

  it('says whether something would be lost, YAML with a mistake in it too, and no longer when it is gone', async () => {
    const unsaved: boolean[] = []
    const { q } = mount({ class: 'my.own.Script' }, undefined, { onUnsaved: (is: boolean) => unsaved.push(is) })
    await later()
    expect(unsaved).toEqual([false])
    await type(q('textarea') as HTMLTextAreaElement, 'class: [')
    expect(unsaved).toEqual([false, true])
    app!.unmount()
    app = null
    expect(unsaved.at(-1)).toBe(false)
  })
})

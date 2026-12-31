import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, ref, type App } from 'vue'

const command = (params: string[] = []) => ({ params: params.map((name) => ({ name, type: 'float' })) })
const modules = ref([
  {
    jid: 'telescope@a',
    fullJid: 'telescope@a/pyobs',
    interfaces: {
      IMotion: { name: 'IMotion', version: 1, commands: { init: command(), park: command(), stop_motion: command(['device']) } },
      IPointingRaDec: { name: 'IPointingRaDec', version: 1, commands: { move_radec: command(['ra', 'dec']) } },
    },
  },
])
type Answer = { success: boolean; value: unknown; errorClass?: string }
let sent: { method: string; answer: (a: Answer) => void }[] = []
const executeMethod = (_to: string, method: string) => new Promise<Answer>((answer) => sent.push({ method, answer }))
const subscribeState = () => ({ value: ref(undefined), unsubscribe: () => {} })
vi.mock('@/composables/useXmpp', () => ({ useXmpp: () => ({ modules, executeMethod, subscribeState }) }))

const { default: TelescopeView } = await import('../views/TelescopeView.vue')

describe('Stop of a telescope', () => {
  let app: App
  let root: HTMLElement
  const button = (text: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!
  const tap = async (text: string) => {
    button(text).click()
    await nextTick()
  }
  const answered = async (at: number, answer: Answer = { success: true, value: null }) => {
    sent[at]!.answer(answer)
    await new Promise((resolve) => setTimeout(resolve))
  }
  const methods = () => sent.map((s) => s.method)

  beforeEach(() => {
    sent = []
    root = document.createElement('div')
    app = createApp(TelescopeView, { jid: 'telescope@a' })
    app.mount(root)
  })
  afterEach(() => app.unmount())

  it.each([['Init', 'init'], ['Park', 'park']])('works with one tap during %s, and again before it is answered', async (name, method) => {
    await tap(name)
    expect(sent).toHaveLength(0)
    await tap(`Confirm ${name}?`)
    expect([button('Init').disabled, button('Park').disabled, button('Stop').disabled]).toEqual([true, true, false])
    await tap('Stop')
    await tap('Stop')
    expect(methods()).toEqual([method, 'stop_motion', 'stop_motion'])
    await answered(1, { success: false, value: 'busy', errorClass: 'DeviceBusyError' })
    await answered(2)
    // Still moving, as far as anybody knows.
    expect(button('Init').disabled).toBe(true)
    await answered(0)
    expect(button('Init').disabled).toBe(false)
    expect(button('Stop').querySelector('[role=status]')).toBeNull()
    expect(root.textContent).toContain('DeviceBusyError: busy')
  })

  it('takes back the first tap of Move', async () => {
    await tap('Move')
    expect(button('Confirm move?')).toBeDefined()
    await tap('Stop')
    expect(button('Move')).toBeDefined()
    expect(methods()).toEqual(['stop_motion'])
  })
})

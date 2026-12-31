import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'

const roof = (jid: string) => ({
  jid,
  fullJid: `${jid}/pyobs`,
  interfaces: { IRoof: { name: 'IRoof', version: 1, commands: { init: { params: [] }, park: { params: [] }, stop_motion: { params: [{ name: 'device' }] } } } },
})
const modules = ref([roof('roof@a'), roof('dome@a')])
type Answer = { success: boolean; value: unknown; errorClass?: string }
let sent: { to: string; method: string; params: unknown[]; answer: (a: Answer) => void }[] = []
const executeMethod = (to: string, method: string, params: unknown[]) => new Promise<Answer>((answer) => sent.push({ to, method, params, answer }))
vi.mock('@/composables/useXmpp', () => ({ useXmpp: () => ({ modules, executeMethod, subscribeState: vi.fn() }) }))

const { default: RoofView } = await import('../views/RoofView.vue')

describe('the buttons of a roof', () => {
  let app: App
  let root: HTMLElement
  const jid = ref('')
  const button = (at: number) => root.querySelectorAll('button')[at]!
  const [OPEN, CLOSE, STOP] = [0, 1, 2]
  const tap = async (at: number) => {
    button(at).click()
    await nextTick()
  }
  const answered = async (at: number, answer: Answer = { success: true, value: null }) => {
    sent[at]!.answer(answer)
    await new Promise((resolve) => setTimeout(resolve))
  }
  const methods = () => sent.map((s) => s.method)

  beforeEach(() => {
    sent = []
    jid.value = 'roof@a'
    root = document.createElement('div')
    app = createApp({ render: () => h(RoofView, { jid: jid.value }) })
    app.mount(root)
  })
  afterEach(() => {
    vi.useRealTimers()
    app.unmount()
  })

  it.each([[OPEN, 'init', 'Confirm open?'], [CLOSE, 'park', 'Confirm close?']])('Open and Close need a second tap (%i)', async (at, method, text) => {
    await tap(at)
    expect(button(at).textContent).toContain(text)
    expect(sent).toHaveLength(0)
    await tap(at)
    expect(sent.map((s) => [s.to, s.method])).toEqual([['roof@a/pyobs', method]])
  })

  it('a first tap ends after a while, with the other button, with Stop, and does not count for another roof', async () => {
    await tap(OPEN)
    await tap(CLOSE)
    await tap(OPEN)
    expect(sent).toHaveLength(0)
    await tap(STOP)
    expect(button(OPEN).textContent?.trim()).toBe('Open')
    expect(methods()).toEqual(['stop_motion'])
    await tap(OPEN)
    jid.value = 'dome@a'
    await nextTick()
    await tap(OPEN)
    expect(methods()).toEqual(['stop_motion'])
    vi.useFakeTimers()
    await tap(CLOSE)
    vi.advanceTimersByTime(3000)
    await nextTick()
    expect(button(CLOSE).textContent?.trim()).toBe('Close')
  })

  it('Stop works with one tap while the roof moves, and again before it is answered', async () => {
    await tap(OPEN)
    await tap(OPEN)
    expect([button(OPEN).disabled, button(CLOSE).disabled, button(STOP).disabled]).toEqual([true, true, false])
    await tap(STOP)
    expect(button(STOP).disabled).toBe(false)
    await tap(STOP)
    expect(methods()).toEqual(['init', 'stop_motion', 'stop_motion'])
    expect(sent[1]!.params).toEqual([null])
    await answered(1)
    // Still opening, as far as anybody knows.
    expect(button(OPEN).disabled).toBe(true)
    await answered(2)
    expect(button(STOP).querySelector('[role=status]')).toBeNull()
    await answered(0, { success: false, value: 'aborted', errorClass: 'InitError' })
    expect(root.textContent).toContain('InitError: aborted')
    expect(button(OPEN).disabled).toBe(false)
  })

  it('says so when Stop fails, also after Open was answered', async () => {
    await tap(OPEN)
    await tap(OPEN)
    await tap(STOP)
    await answered(1, { success: false, value: 'busy', errorClass: 'DeviceBusyError' })
    await answered(0)
    expect(root.textContent).toContain('DeviceBusyError: busy')
  })
})

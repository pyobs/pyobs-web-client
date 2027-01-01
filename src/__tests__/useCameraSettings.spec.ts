import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, ref, shallowRef, type EffectScope } from 'vue'
import type { PyobsModule } from '../composables/useXmpp'
import { parseWireType } from '../pyobs-codec'

// What the Camera page shows and sends (issue #103), against a camera like the FLI KL4040: two gains, each with an offset (black level).
const published = ref<Record<string, unknown>>({})
const stopped = vi.fn()
vi.mock('@/composables/useXmpp', () => ({
  useXmpp: () => ({ subscribeState: (jid: string, name: string) => ({ value: computed(() => published.value[`${jid} ${name}`]), unsubscribe: () => stopped(name) }) }),
}))
const { STATE_TIMEOUT_MS, useCameraSettings } = await import('../composables/useCameraSettings')

const JID = 'kl4040@site.example'
const iface = (commands: Record<string, Record<string, string>>, enums: Record<string, string[]> = {}) => ({
  version: 1, enums, structs: {}, state: { node: '', fields: [] },
  commands: Object.fromEntries(Object.entries(commands).map(([name, params]) => [name, { name, params: Object.entries(params).map(([p, type]) => ({ name: p, type: parseWireType(type) })) }])),
})
const WINDOW = iface({ set_window: { left: 'int32', top: 'int32', width: 'int32', height: 'int32' } })
const GAIN = iface({ set_gain: { gain: 'float64', device: 'int32' }, set_offset: { offset: 'float64', device: 'int32' } })
const camera = (changes: object = {}, jid = JID) =>
  ({
    jid,
    interfaces: {
      IWindow: WINDOW,
      IBinning: iface({ set_binning: { x: 'int32', y: 'int32' } }),
      IExposureTime: iface({ set_exposure_time: { exposure_time: 'float64' } }),
      IImageType: iface({ set_image_type: { image_type: 'enum(ImageType)' } }, { ImageType: ['bias', 'dark', 'object'] }),
      IGain: GAIN,
    },
    capabilities: {
      IWindow: { full_frame_x: 0, full_frame_y: 0, full_frame_width: 4096, full_frame_height: 4096 },
      IBinning: { binnings: [{ x: 1, y: 1 }, { x: 2, y: 2 }] },
      IGain: { devices: [{ label: 'high', values: [2.8, 16.5] }, { label: 'low', values: [0.4, 1.2] }] },
    },
    ...changes,
  }) as unknown as PyobsModule

const STATES = {
  IWindow: { x: 0, y: 0, width: 4096, height: 4096 },
  IBinning: { x: 2, y: 2 },
  IExposureTime: { exposure_time: 1.5 },
  IImageType: { image_type: 'dark' },
  IGain: { gain: 16.5, offset: 15800, gains: [16.5, 0.4], offsets: [15800, 15605] },
}
function publish(states: Record<string, unknown>, jid = JID): Promise<void> {
  published.value = { ...published.value, ...Object.fromEntries(Object.entries(states).map(([name, value]) => [`${jid} ${name}`, value])) }
  return nextTick()
}

let scope: EffectScope
const mod = shallowRef<PyobsModule | undefined>()
function open(module = camera()) {
  mod.value = module
  return scope.run(() => useCameraSettings(mod as Parameters<typeof useCameraSettings>[0]))!
}
type Form = ReturnType<typeof open>
const toSend = (form: Form) => Object.fromEntries(form.commands.value.map((c) => [`${c.schema.name}${c.schema.name.match(/gain|offset/) ? c.params[1] : ''}`, c.params]))
const edit = (form: Form, values: Record<string, unknown>) => Object.assign(form.params.value, values)

beforeEach(() => {
  vi.useFakeTimers()
  scope = effectScope()
  published.value = {}
  stopped.mockClear()
})
afterEach(() => {
  scope.stop()
  vi.useRealTimers()
})

describe('the settings of the Camera page', () => {
  it('are those of the camera, and gain and offset are not sent unless edited', async () => {
    const form = open()
    await publish(STATES)
    expect(form.params.value).toEqual({
      left: '0', top: '0', width: '2048', height: '2048', x: '2', y: '2', exposure_time: '1.5', image_type: 'dark',
      'gain.0': '16.5', 'gain.1': '0.4', 'offset.0': '15800', 'offset.1': '15605',
    })
    // The window goes out in unbinned pixels.
    expect(toSend(form)).toEqual({ set_binning: [2, 2], set_window: [0, 0, 4096, 4096], set_exposure_time: [1.5], set_image_type: ['dark'] })
    expect(form.commands.value[0]!.schema.name).toBe('set_binning')
  })

  it('follow the camera, but not in a field that is edited', async () => {
    const form = open()
    await publish(STATES)
    edit(form, { exposure_time: 10, 'gain.1': '1.2' })
    await publish({ IExposureTime: { exposure_time: 3 }, IImageType: { image_type: 'object' }, IGain: { ...STATES.IGain, gains: [2.8, 0.4] } })
    expect(form.params.value).toMatchObject({ exposure_time: 10, image_type: 'object', 'gain.0': '2.8', 'gain.1': '1.2' })
    expect(toSend(form)).toMatchObject({ set_exposure_time: [10], set_image_type: ['object'], set_gain1: [1.2, 1] })
    expect(toSend(form)).not.toHaveProperty('set_gain0')
    expect(toSend(form)).not.toHaveProperty('set_offset0')
    // An update of the module itself is no reason to lose edits.
    mod.value = camera()
    await nextTick()
    expect(form.params.value.exposure_time).toBe(10)
    expect(stopped).not.toHaveBeenCalled()
  })

  it('are no edits any more once they are sent', async () => {
    const form = open()
    await publish(STATES)
    edit(form, { 'gain.0': 3, 'offset.1': 15700, exposure_time: 7 })
    const sent: string[] = []
    const error = await form.apply(async ({ schema, params }) => {
      sent.push(`${schema.name} ${params.join(' ')}`)
      // The camera takes the closest gain, and says so before it answers.
      if (schema.name === 'set_gain') await publish({ IGain: { ...STATES.IGain, gains: [2.8, 0.4] } })
      return ''
    })
    expect(error).toBe('')
    expect(sent).toEqual(['set_binning 2 2', 'set_window 0 0 4096 4096', 'set_exposure_time 7', 'set_gain 3 0', 'set_offset 15700 1', 'set_image_type dark'])
    expect(form.params.value).toMatchObject({ 'gain.0': '2.8', 'offset.1': '15700', exposure_time: '7' })
    expect(Object.keys(toSend(form))).not.toContain('set_gain0')
    await publish({ IExposureTime: { exposure_time: 7 } })
    await publish({ IExposureTime: { exposure_time: 20 } })
    expect(form.params.value.exposure_time).toBe('20')
  })

  it('stay edited if they are refused, and nothing after it is sent', async () => {
    const form = open()
    await publish(STATES)
    edit(form, { 'gain.0': 99 })
    const sent: string[] = []
    const error = await form.apply(async ({ schema }) => {
      sent.push(schema.name)
      return schema.name === 'set_gain' ? 'outside of the table' : ''
    })
    expect(error).toBe('Gain: outside of the table')
    expect(sent.at(-1)).toBe('set_gain')
    expect(toSend(form)).toMatchObject({ set_gain0: [99, 0] })
    edit(form, { 'gain.0': '' })
    expect(toSend(form)).not.toHaveProperty('set_gain0')
  })

  it('send the window the camera has exactly, also if the binning does not divide it', async () => {
    const form = open()
    await publish({ ...STATES, IWindow: { x: 101, y: 51, width: 1001, height: 501 } })
    expect(form.params.value).toMatchObject({ left: '50', top: '25', width: '500', height: '250' })
    expect(toSend(form).set_window).toEqual([101, 51, 1001, 501])
    edit(form, { width: 400 })
    expect(toSend(form).set_window).toEqual([100, 50, 800, 500])
    form.setFullFrame()
    expect(toSend(form).set_window).toEqual([0, 0, 4096, 4096])
  })

  it('go to the full frame with another binning', async () => {
    const form = open()
    // Its size in 1x1 is that of the full frame in 2x2.
    await publish({ ...STATES, IBinning: { x: 1, y: 1 }, IWindow: { x: 0, y: 0, width: 2048, height: 2048 } })
    form.binningSelection.value = '2x2'
    await nextTick()
    expect(form.params.value).toMatchObject({ width: '2048', height: '2048' })
    expect(form.windowLimits.value!.width.max).toBe(2048)
    expect(toSend(form)).toMatchObject({ set_binning: [2, 2], set_window: [0, 0, 4096, 4096] })
  })

  it('wait for the camera, but not forever, and never make up a gain or an offset', async () => {
    const form = open()
    expect(form.waiting.value).toBe(true)
    const { IBinning: _, IGain: __, ...some } = STATES
    await publish(some)
    expect(form.waiting.value).toBe(true)
    vi.advanceTimersByTime(STATE_TIMEOUT_MS)
    expect(form.waiting.value).toBe(false)
    expect(form.params.value).toMatchObject({ x: '1', width: '4096', 'gain.0': '', 'offset.0': '' })
    expect(Object.keys(toSend(form)).sort()).toEqual(['set_binning', 'set_exposure_time', 'set_image_type', 'set_window'])
    // What was sent stays, as the camera never says.
    edit(form, { 'gain.0': '2.8' })
    await form.apply(async () => '')
    await publish({ IExposureTime: { exposure_time: 2 } })
    expect(form.params.value['gain.0']).toBe('2.8')
    expect(toSend(form)).not.toHaveProperty('set_gain0')
  })

  it('have one gain and one offset without capabilities, also for an old module without devices', async () => {
    const old = camera({
      interfaces: { IGain: iface({ set_gain: { gain: 'float64' }, set_offset: { offset: 'float64' } }) },
      capabilities: {},
    })
    const form = open(old)
    await publish({ IGain: { gain: 2, offset: 10 } })
    expect(form.waiting.value).toBe(false)
    expect(form.gainDevices.value).toEqual([{ index: 0, label: '', values: [], gain: true, offset: true }])
    edit(form, { 'gain.0': 4, 'offset.0': 0 })
    expect(form.commands.value.map((c) => c.params)).toEqual([[4], [0]])
  })

  it('have an offset per gain only if the camera has', async () => {
    const form = open()
    await publish({ IGain: { gain: 16.5, offset: 100, gains: [16.5, 0.4], offsets: [] } })
    expect(form.gainDevices.value.map((d) => [d.label, d.gain, d.offset])).toEqual([['high', true, true], ['low', true, false]])
  })

  it('are those of another camera after changing to it, edits do not go along', async () => {
    const form = open()
    await publish(STATES)
    await publish({ ...STATES, IExposureTime: { exposure_time: 60 } }, 'other@site.example')
    edit(form, { exposure_time: 5, 'gain.0': 2.8 })
    // Gone and back: still the same camera.
    mod.value = undefined
    await nextTick()
    mod.value = camera()
    await nextTick()
    await nextTick()
    expect(form.params.value.exposure_time).toBe(5)
    mod.value = undefined
    await nextTick()
    mod.value = camera({}, 'other@site.example')
    await nextTick()
    await nextTick()
    expect(form.params.value).toMatchObject({ exposure_time: '60', 'gain.0': '16.5' })
    expect(toSend(form)).not.toHaveProperty('set_gain0')
  })
})

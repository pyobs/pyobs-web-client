import { computed, onScopeDispose, ref, shallowRef, watch, type DeepReadonly, type Ref } from 'vue'
import { useXmpp, type PyobsModule } from '@/composables/useXmpp'
import { defaultParamValue, paramValueFromString, type CommandSchema, type FieldSchema } from '@/pyobs-codec'

// The settings form of the Camera page (CameraView.vue): what it shows, and what is sent before an exposure.
//
// A field shows the value the module publishes and follows it until the user edits it. All settings are sent before each exposure, as in
// pyobs-gui's camerawidget.py. Gain and offset are the exception, they are only sent if the user edited them: a module may change them
// itself, e.g. the offset (black level) of the FLI KL4040 with the binning, and no default fits every camera (issue #103).
//
// The window is shown in binned pixels, but modules take and publish it in unbinned ones.

export type SettingsGroup = {
  key: string
  title: string
  schemas: CommandSchema[]
  fields: FieldSchema[]
  enums: Record<string, string[]>
  capabilities: Record<string, unknown> | undefined
}

// One gain of the camera and the offset that belongs to it. `values`: the gains it can have, empty for any.
export type GainDevice = { index: number; label: string; values: number[]; gain: boolean; offset: boolean }

// A command to send. `shown`: what its fields showed.
export type SettingsCommand = { title: string; schema: CommandSchema; params: unknown[]; iface: string; shown: Record<string, string> }

type Binning = { x: number; y: number }
type Window = { x: number; y: number; width: number; height: number }
type GainState = { gain?: number; offset?: number; gains?: number[]; offsets?: number[] }

const GROUPS: { key: string; title: string; iface: string; commands: string[] }[] = [
  { key: 'window', title: 'Window', iface: 'IWindow', commands: ['set_window'] },
  { key: 'binning', title: 'Binning', iface: 'IBinning', commands: ['set_binning'] },
  { key: 'imageFormat', title: 'Image format', iface: 'IImageFormat', commands: ['set_image_format'] },
  { key: 'exposureTime', title: 'Exposure time', iface: 'IExposureTime', commands: ['set_exposure_time'] },
  { key: 'gain', title: 'Gain', iface: 'IGain', commands: ['set_gain', 'set_offset'] },
  { key: 'imageType', title: 'Image type', iface: 'IImageType', commands: ['set_image_type'] },
]
// The binning first: it can change the gain and the offset, which then have to be set after it.
const SEND_ORDER = ['binning', 'window', 'imageFormat', 'exposureTime', 'gain', 'imageType']

// The field of the form -> the field of the state.
const STATE_FIELDS: Record<string, Record<string, string>> = {
  window: { left: 'x', top: 'y', width: 'width', height: 'height' },
  binning: { x: 'x', y: 'y' },
  imageFormat: { fmt: 'image_format' },
  exposureTime: { exposure_time: 'exposure_time' },
  imageType: { image_type: 'image_type' },
}

// A module that has not published a setting after this long is not waited for any longer.
export const STATE_TIMEOUT_MS = 5_000

const text = (value: unknown): string => (value === undefined || value === null ? '' : String(value))

export function binningOptions(capabilities: Record<string, unknown> | undefined): Binning[] {
  return (capabilities?.binnings as Binning[] | undefined) ?? []
}

export function windowFullFrame(capabilities: Record<string, unknown> | undefined): Window | undefined {
  const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((k) => capabilities?.[`full_frame_${k}`])
  return typeof x === 'number' && typeof y === 'number' && typeof width === 'number' && typeof height === 'number' ? { x, y, width, height } : undefined
}

export function useCameraSettings(mod: Readonly<Ref<DeepReadonly<PyobsModule> | undefined>>) {
  const { subscribeState } = useXmpp()

  const groups = computed<SettingsGroup[]>(() =>
    GROUPS.flatMap(({ key, title, iface: name, commands }) => {
      const iface = mod.value?.interfaces[name]
      const schemas = commands.map((c) => iface?.commands[c]).filter((s) => s !== undefined) as CommandSchema[]
      if (!iface || !schemas.length) return []
      return [
        {
          key,
          title,
          schemas,
          fields: schemas.flatMap((s) => s.params),
          enums: iface.enums as Record<string, string[]>,
          capabilities: mod.value!.capabilities[name] as Record<string, unknown> | undefined,
        },
      ]
    }),
  )
  const groupOf = (key: string) => groups.value.find((g) => g.key === key)
  const ifaceOf = (key: string) => GROUPS.find((g) => g.key === key)!.iface

  // ── What the module publishes ──
  const states = shallowRef<Record<string, Record<string, unknown> | undefined>>({})
  const waitedLongEnough = ref(false)
  let stops: (() => void)[] = []
  const stop = () => {
    for (const s of stops) s()
    stops = []
  }
  // By name and version: the module object itself is another one with every change of the module.
  const subscriptions = computed(() =>
    JSON.stringify([mod.value?.jid, groups.value.map((g) => [ifaceOf(g.key), mod.value!.interfaces[ifaceOf(g.key)]!.version])]),
  )
  watch(
    subscriptions,
    (key) => {
      stop()
      states.value = {}
      waitedLongEnough.value = false
      const [jid, ifaces] = JSON.parse(key) as [string | null, [string, number][]]
      if (!jid) return
      for (const [name, version] of ifaces) {
        const { value, unsubscribe } = subscribeState(jid, name, version)
        stops.push(
          unsubscribe,
          watch(value, (v) => (states.value = { ...states.value, [name]: (v ?? undefined) as Record<string, unknown> | undefined }), { immediate: true }),
        )
      }
      const timer = setTimeout(() => (waitedLongEnough.value = true), STATE_TIMEOUT_MS)
      stops.push(() => clearTimeout(timer))
    },
    { immediate: true },
  )
  onScopeDispose(stop)

  // An exposure now would send defaults instead of the settings of the camera.
  const waiting = computed(
    () => !waitedLongEnough.value && groups.value.some((g) => mod.value?.interfaces[ifaceOf(g.key)]?.state && !states.value[ifaceOf(g.key)]),
  )

  // ── The form ──
  // What the fields show. ParamForm.vue writes into it, number inputs put numbers there.
  const params = ref<Record<string, string>>({})
  // What was put there last, not by the user. A field that shows something else is edited.
  const shown = ref<Record<string, string>>({})
  // The value a field has without an edit, and the state it came from.
  let base: Record<string, string> = {}
  let from: Record<string, unknown> = {}

  const edited = (name: string) => text(params.value[name]) !== text(shown.value[name])
  function show(name: string, value: string): void {
    params.value[name] = value
    shown.value[name] = value
  }

  const binning = computed<Binning>(() => {
    const [x, y] = [Number(params.value.x), Number(params.value.y)]
    return { x: x > 0 ? x : 1, y: y > 0 ? y : 1 }
  })
  const binned = (field: string, value: number) => Math.floor(value / (field === 'left' || field === 'width' ? binning.value.x : binning.value.y))

  const gainDevices = computed<GainDevice[]>(() => {
    const group = groupOf('gain')
    if (!group) return []
    const has = (command: string) => group.schemas.find((s) => s.name === command)
    const several = (command: string) => has(command)?.params.some((p) => p.name === 'device') ?? false
    const devices = (group.capabilities?.devices as { label?: string; values?: number[] }[] | undefined) ?? []
    const state = states.value.IGain as GainState | undefined
    // Without a list in the state, the offset is that of device 0.
    const offsets = state ? Math.max(1, state.offsets?.length ?? 0) : devices.length
    return (devices.length ? devices : [{}]).flatMap((device, index) => {
      const gain = !!has('set_gain') && (index === 0 || several('set_gain'))
      const offset = !!has('set_offset') && (index === 0 || (several('set_offset') && index < offsets))
      return gain || offset ? [{ index, label: device.label ?? '', values: [...(device.values ?? [])], gain, offset }] : []
    })
  })

  function unedited(group: SettingsGroup, field: FieldSchema): string {
    const state = states.value[ifaceOf(group.key)]
    const published = state?.[STATE_FIELDS[group.key]?.[field.name] ?? field.name]
    if (published !== undefined && published !== null) return group.key === 'window' ? text(binned(field.name, Number(published))) : text(published)

    if (group.key === 'window') {
      const full = windowFullFrame(group.capabilities)
      const name = STATE_FIELDS.window![field.name] as keyof Window | undefined
      if (full && name) return text(binned(field.name, full[name]))
    }
    if (group.key === 'binning' && (field.name === 'x' || field.name === 'y')) return text(binningOptions(group.capabilities)[0]?.[field.name] ?? 1)
    return defaultParamValue(field.type, group.enums)
  }

  function update(iface: string, name: string, value: string): void {
    const changed = value !== base[name] || states.value[iface] !== from[name]
    base[name] = value
    from[name] = states.value[iface]
    // Without a new value the field keeps what was sent: a module may publish nothing at all.
    if (changed && !edited(name)) show(name, value)
  }

  function refresh(): void {
    // The binning first, the window depends on it.
    for (const key of SEND_ORDER) {
      const group = groupOf(key)
      if (group && key !== 'gain') for (const field of group.fields) update(ifaceOf(key), field.name, unedited(group, field))
    }
    const state = states.value.IGain as GainState | undefined
    for (const { index } of gainDevices.value) {
      // Empty if the module does not say.
      update('IGain', `gain.${index}`, text(state?.gains?.[index] ?? (index === 0 ? state?.gain : undefined)))
      update('IGain', `offset.${index}`, text(state?.offsets?.[index] ?? (index === 0 ? state?.offset : undefined)))
    }
  }

  let camera = mod.value?.jid
  watch(
    () => mod.value?.jid,
    (jid) => {
      // Gone and back again is the same camera, edits stay.
      if (!jid || jid === camera) return
      camera = jid
      params.value = {}
      shown.value = {}
      base = {}
      from = {}
    },
  )
  watch([groups, states, binning], refresh, { immediate: true })

  const windowLimits = computed(() => {
    const full = windowFullFrame(groupOf('window')?.capabilities)
    if (!full) return undefined
    const [width, height] = [binned('width', full.width), binned('height', full.height)]
    return { left: { min: 0, max: width }, top: { min: 0, max: height }, width: { min: 0, max: width }, height: { min: 0, max: height } }
  })

  function setFullFrame(): void {
    const full = windowFullFrame(groupOf('window')?.capabilities)
    if (!full) return
    for (const [field, name] of Object.entries(STATE_FIELDS.window!)) params.value[field] = text(binned(field, full[name as keyof Window]))
  }

  // As in pyobs-gui, another binning goes back to the full frame.
  const binningSelection = computed({
    get: () => `${params.value.x}x${params.value.y}`,
    set: (selected: string) => {
      const [x, y] = selected.split('x')
      params.value.x = x ?? '1'
      params.value.y = y ?? '1'
      // First the window of the camera in the new pixels, or the full frame could look like no edit.
      refresh()
      setFullFrame()
    },
  })

  // ── Sending ──
  const commands = computed<SettingsCommand[]>(() =>
    SEND_ORDER.flatMap((key): SettingsCommand[] => {
      const group = groupOf(key)
      if (!group) return []
      const iface = ifaceOf(key)
      const command = (schema: CommandSchema, names: string[], value: (field: FieldSchema) => unknown): SettingsCommand => ({
        title: group.title,
        schema,
        params: schema.params.map(value),
        iface,
        shown: Object.fromEntries(names.map((name) => [name, text(params.value[name])])),
      })

      if (key === 'gain') {
        return group.schemas.flatMap((schema) => {
          const what = schema.name === 'set_gain' ? 'gain' : 'offset'
          return gainDevices.value.flatMap((device) => {
            const name = `${what}.${device.index}`
            const value = text(params.value[name])
            if (!device[what] || !edited(name) || value === '') return []
            return [command(schema, [name], (p) => (p.name === what ? Number(value) : p.name === 'device' ? device.index : null))]
          })
        })
      }

      return group.schemas.map((schema) => {
        const names = schema.params.map((p) => p.name)
        const state = states.value[iface]
        return command(schema, names, (p) => {
          if (key === 'window' && p.name in STATE_FIELDS.window!) {
            // Exactly what the camera has, if it is not edited: the binning may not divide it.
            if (state && !names.some(edited)) return state[STATE_FIELDS.window![p.name]!]
            const factor = p.name === 'left' || p.name === 'width' ? binning.value.x : binning.value.y
            return Number(params.value[p.name] || 0) * factor
          }
          return paramValueFromString(text(params.value[p.name]), p.type)
        })
      })
    }),
  )

  // Sends all of them with `send`, which returns an error, or '' if it went well. Stops at the first error.
  async function apply(send: (command: SettingsCommand) => Promise<string>): Promise<string> {
    for (const command of commands.value) {
      const before = states.value[command.iface]
      const error = await send(command)
      if (error) return `${command.title}: ${error}`
      // No longer an edit, unless the user has gone on typing.
      for (const [name, value] of Object.entries(command.shown)) {
        if (text(params.value[name]) !== value) continue
        // The module may have taken another value than the one that was sent.
        show(name, states.value[command.iface] !== before ? (base[name] ?? value) : value)
      }
    }
    return ''
  }

  return { groups, params, gainDevices, binningSelection, windowLimits, setFullFrame, waiting, commands, apply }
}

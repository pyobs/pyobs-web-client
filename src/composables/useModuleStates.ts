import { onUnmounted, ref, watch, type DeepReadonly, type WatchStopHandle } from 'vue'
import { useXmpp, type PyobsModule } from '@/composables/useXmpp'
import { interfaceLabel } from '@/utils/interfaceLabel'

// What the modules on XMPP are doing right now, from the states their interfaces publish.
export type LiveState = { bucket: 'attention' | 'running' | 'idle'; status: string; interfaceName: string }
type Module = DeepReadonly<PyobsModule>
type Entry = { interfaceName: string; status: string }

const IDLE: LiveState = { bucket: 'idle', status: '', interfaceName: '' }

// PARKED/POSITIONED are settled MotionStatus values, same as IDLE — a parked
// telescope or a positioned filter wheel isn't "doing something" (see #31).
const IDLE_STATUSES = new Set(['IDLE', 'READY', 'UNKNOWN', 'PARKED', 'POSITIONED'])

export function liveState(entries: readonly Entry[]): LiveState {
  const as = (bucket: LiveState['bucket'], e: Entry): LiveState => ({ bucket, status: e.status.toUpperCase(), interfaceName: e.interfaceName })
  const error = entries.find((e) => e.status.toUpperCase() === 'ERROR')
  if (error) return as('attention', error)
  const busy = entries.find((e) => !IDLE_STATUSES.has(e.status.toUpperCase()))
  return busy ? as('running', busy) : IDLE
}

export const liveText = (state: LiveState): string => (state.status ? `${state.status} — ${interfaceLabel(state.interfaceName)}` : '')

// Unlike the desktop Dashboard (subscribes lazily, only for expanded rows), a list with the problems first needs every
// module's status up front — so every stateful interface is subscribed live as long as the list is shown. A real cost, worth
// knowing: significantly more live pubsub subscriptions than the desktop Dashboard ever holds at once.
export function useModuleStates(modules: () => readonly Module[]) {
  const { subscribeState } = useXmpp()
  const entries = ref<Map<string, Entry[]>>(new Map())
  const subs = new Map<string, () => void>()

  function set(jid: string, interfaceName: string, status: string | undefined): void {
    const next = new Map(entries.value)
    const list = (next.get(jid) ?? []).filter((e) => e.interfaceName !== interfaceName)
    if (status) list.push({ interfaceName, status })
    next.set(jid, list)
    entries.value = next
  }

  watch(
    modules,
    (mods) => {
      const wanted = new Set<string>()
      for (const mod of mods) {
        for (const iface of Object.values(mod.interfaces).filter((i) => i.state)) {
          const key = `${mod.jid}:${iface.name}:${iface.version}`
          wanted.add(key)
          if (subs.has(key)) continue
          const { value, unsubscribe } = subscribeState(mod.jid, iface.name, iface.version)
          const stop: WatchStopHandle = watch(
            value,
            (v) => set(mod.jid, iface.name, v && typeof v === 'object' && 'status' in v ? String((v as { status: unknown }).status) : undefined),
            { immediate: true },
          )
          subs.set(key, () => {
            stop()
            unsubscribe()
            set(mod.jid, iface.name, undefined)
          })
        }
      }
      for (const [key, end] of subs) {
        if (wanted.has(key)) continue
        end()
        subs.delete(key)
      }
    },
    { immediate: true, deep: true },
  )

  onUnmounted(() => {
    for (const end of subs.values()) end()
    subs.clear()
  })

  return { stateOf: (jid: string): LiveState => liveState(entries.value.get(jid) ?? []) }
}

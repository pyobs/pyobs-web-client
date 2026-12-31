import { computed, ref } from 'vue'
import type { PortalAdapter } from './adapter'
import { createReservation, deleteReservation, fetchMe, listReservations, patchReservation, type TaskError, type TaskResult } from './api'
import type { Reservation, ReservationBody } from './reservations'

// The reservations of a telescope, read again while the page is shown. The caller says when it is in the background or a form
// is open (`setPaused`), and stops it at the end.

export const RESERVATIONS_REFRESH_MS = 60_000

export function createReservations(options: { getApi: () => Promise<PortalAdapter | null> }) {
  // Null until known, the oldest first.
  const all = ref<Reservation[] | null>(null)
  // Null until known.
  const canManage = ref<boolean | null>(null)
  const error = ref<TaskError | { kind: 'noPortal' } | null>(null)
  const fetchedAt = ref<number | null>(null)
  const loading = ref(false)

  let active = false
  let paused = false
  let timer: ReturnType<typeof setTimeout> | undefined
  // An answer that was overtaken by a newer request is thrown away.
  let generation = 0

  function schedule(): void {
    clearTimeout(timer)
    if (!active || paused) return
    // Asking again doesn't change these.
    if (error.value && ['signedOut', 'noAccess', 'noPortal'].includes(error.value.kind)) return
    timer = setTimeout(() => void load(), RESERVATIONS_REFRESH_MS)
  }

  async function load(): Promise<void> {
    clearTimeout(timer)
    const mine = ++generation
    loading.value = true
    const api = await options.getApi()
    const [list, me] = api ? await Promise.all([listReservations(api), fetchMe(api)]) : [null, null]
    if (mine !== generation) return
    loading.value = false
    if (me?.ok) canManage.value = me.value.canManageReservations
    // Without an answer nobody can say, so nothing is offered that might be refused.
    else canManage.value ??= false
    error.value = !list ? { kind: 'noPortal' } : list.ok ? null : list.error
    if (list?.ok) {
      all.value = list.value
      fetchedAt.value = Date.now()
    }
    schedule()
  }

  // After every write the list is read again, also when nobody knows whether it was done.
  async function write<T>(send: (api: PortalAdapter) => Promise<TaskResult<T>>): Promise<TaskResult<T>> {
    const api = await options.getApi()
    const result: TaskResult<T> = api ? await send(api) : { ok: false, error: { kind: 'unavailable' } }
    if (result.ok || ['unknown', 'notFound'].includes(result.error.kind)) await load()
    return result
  }

  return {
    all: computed(() => all.value), canManage, error, fetchedAt, loading,
    reload: () => void load(),
    create: (body: ReservationBody) => write((api) => createReservation(api, body)),
    change: (id: number, body: ReservationBody) => write((api) => patchReservation(api, id, body)),
    remove: (id: number) => write((api) => deleteReservation(api, id)),
    start(): void {
      active = true
      void load()
    },
    stop(): void {
      active = false
      generation++
      clearTimeout(timer)
    },
    setPaused(value: boolean): void {
      if (paused === value) return
      paused = value
      if (paused) clearTimeout(timer)
      else if (active && Date.now() - (fetchedAt.value ?? 0) >= RESERVATIONS_REFRESH_MS) void load()
      else schedule()
    },
  }
}

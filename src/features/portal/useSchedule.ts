import { computed, ref } from 'vue'
import type { PortalAdapter } from './adapter'
import { fetchMe, fetchProjects, fetchSite, fetchTaskNames, listObservationsBetween, listReservations, type TaskError, type TaskName } from './api'
import { nightAt, nightOf, stepDate, tonight, type Night, type Site } from './night'
import { NIGHT_STATES, SCHEDULE_STATES, type Observation } from './observations'
import type { Reservation } from './reservations'
import { GRACE_MS } from './timeline'

// The observations of one night, read again while the screen is shown. The caller says when it is in the background
// (`setPaused`) and stops it at the end.

export const REFRESH_MS = 30_000
export const MAX_REFRESH_MS = 300_000

type Options = {
  getApi: () => Promise<PortalAdapter | null>
  // The night to begin with (`2026-12-23`), null for tonight.
  date: string | null
  // Whether the telescope can be reserved, asked when the site is known.
  hasReservations?: () => boolean
}

export function createSchedule(options: Options) {
  const site = ref<Site>(null)
  const night = ref<Night | null>(null)
  // Null: tonight, whichever that is by then.
  const selected = ref<string | null>(options.date)
  const isTonight = ref(options.date === null)
  const observations = ref<Observation[]>([])
  // What of the last night still runs or is planned, while "tonight" is already the next one.
  const rest = ref<Observation[]>([])
  const restDate = ref('')
  // Of all nights. Without an answer the last ones stay.
  const allReservations = ref<Reservation[]>([])
  const reservationsFailed = ref(false)
  const names = ref(new Map<string, TaskName>())
  const projects = ref<{ code: string; name: string }[]>([])
  // Null until known. Others than superusers don't see everything.
  const superuser = ref<boolean | null>(null)
  const error = ref<TaskError | { kind: 'noPortal' } | null>(null)
  // When the shown observations were read, null: not yet for this night.
  const fetchedAt = ref<number | null>(null)
  const loading = ref(false)

  let active = false
  let paused = false
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  // Answers for a night that is no longer shown are thrown away.
  let generation = 0
  let siteKnown = false
  // Tasks that `tasks/` doesn't have either, they are not looked for again and again.
  const unknown = new Set<string>()
  let namesAsked = false

  async function loadNames(api: PortalAdapter): Promise<boolean> {
    const [tasks, list] = await Promise.all([fetchTaskNames(api), fetchProjects(api)])
    if (tasks.ok) names.value = new Map(tasks.value.map((t) => [t.id, t]))
    if (list.ok) projects.value = list.value
    return tasks.ok
  }

  async function loadMissingNames(api: PortalAdapter): Promise<void> {
    const missing = [...observations.value, ...rest.value].map((o) => o.task).filter((t) => t && !names.value.has(t) && !unknown.has(t))
    if (namesAsked && missing.length === 0) return
    if (!(await loadNames(api))) return
    namesAsked = true
    missing.forEach((t) => names.value.has(t) || unknown.add(t))
  }

  // Null: all is well, or nobody waits for it any more.
  async function read(api: PortalAdapter, started: number): Promise<TaskError | null> {
    if (!siteKnown) {
      const result = await fetchSite(api)
      if (started !== generation) return null
      if (!result.ok) return result.error
      site.value = result.value.site
      siteKnown = true
    }
    const now = Date.now()
    const current = tonight(site.value, now)
    if (selected.value === current.date) selected.value = null
    const shown = selected.value === null ? current : nightOf(site.value, selected.value)
    // "Tonight" has moved on: what is there belongs to the last night.
    if (night.value?.date !== shown.date) {
      observations.value = []
      fetchedAt.value = null
    }
    night.value = shown
    isTonight.value = selected.value === null

    // Between sunrise and noon the last night isn't over yet.
    const last = nightAt(site.value, now)
    const hasRest = isTonight.value && last.date !== shown.date
    const [main, left, reserved] = await Promise.all([
      listObservationsBetween(api, NIGHT_STATES, shown.start, shown.end),
      hasRest ? listObservationsBetween(api, SCHEDULE_STATES, now - GRACE_MS, shown.start) : null,
      options.hasReservations?.() ? listReservations(api) : null,
    ])
    if (started !== generation) return null
    if (!main.ok) return main.error
    observations.value = main.value
    if (reserved?.ok) allReservations.value = reserved.value
    reservationsFailed.value = reserved !== null && !reserved.ok
    // Without an answer the hint is just not there.
    rest.value = left?.ok ? left.value.filter((o) => o.start >= last.start && (o.state === 'in_progress' || o.end > now)) : []
    restDate.value = last.date
    fetchedAt.value = Date.now()
    return null
  }

  async function load(): Promise<void> {
    clearTimeout(timer)
    const started = ++generation
    loading.value = true
    const api = await options.getApi()
    if (started !== generation) return
    const problem = api ? await read(api, started) : { kind: 'noPortal' as const }
    if (started !== generation) return
    loading.value = false
    error.value = problem
    failures = problem ? failures + 1 : 0
    schedule()
    if (!api || problem) return
    if (superuser.value === null) {
      void fetchMe(api).then((me) => {
        if (me.ok) superuser.value = me.value.isSuperuser
      })
    }
    void loadMissingNames(api)
  }

  function schedule(): void {
    clearTimeout(timer)
    if (!active || paused) return
    // Asking again doesn't change these.
    if (error.value && ['signedOut', 'noAccess', 'noPortal'].includes(error.value.kind)) return
    timer = setTimeout(() => void load(), Math.min(REFRESH_MS * 2 ** failures, MAX_REFRESH_MS))
  }

  function show(date: string | null): void {
    selected.value = date
    if (siteKnown) {
      const next = date === null ? tonight(site.value, Date.now()) : nightOf(site.value, date)
      if (next.date !== night.value?.date) {
        observations.value = []
        fetchedAt.value = null
      }
      night.value = next
      isTonight.value = next.date === tonight(site.value, Date.now()).date
    }
    rest.value = []
    error.value = null
    failures = 0
    void load()
  }

  // The ones of the shown night, with their warm-up.
  const reservations = computed(() => {
    const n = night.value
    return n ? allReservations.value.filter((r) => r.blockedStart < n.end && r.end > n.start) : []
  })

  return {
    site, night, isTonight, observations, reservations, reservationsFailed, rest, restDate, names, projects, superuser, error, fetchedAt, loading,
    // The night as the address of the screen has it, null for tonight.
    date: computed(() => (isTonight.value ? null : (night.value?.date ?? selected.value))),
    show,
    step: (days: number) => night.value && show(stepDate(night.value.date, days)),
    // Everything again, names and projects too.
    reload(): void {
      unknown.clear()
      namesAsked = false
      failures = 0
      void load()
    },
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
      else if (active && !(error.value && ['signedOut', 'noAccess', 'noPortal'].includes(error.value.kind))) void load()
    },
  }
}

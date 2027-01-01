import { computed } from 'vue'
import { useSiteList } from '@/composables/useSiteList'
import { formatAge } from '@/features/admin/format'
import { isRunning } from '@/features/hub/portalApi'
import { roofStatus, type RoofStatus } from '@/features/hub/roofApi'
import type { SiteCard } from '@/features/hub/useHub'
import type { SiteInfo } from '@/utils/siteInfo'
import { dayPhase, sunAltitude } from '@/utils/sun'

// A weather station that reported longer ago than this is shown as old, not as good or bad.
const WEATHER_STALE_S = 15 * 60

// What the portal says about the telescope counts for as long as this.
const TELESCOPE_STALE_S = 10 * 60

// A roof state that we last read longer ago than this is shown as unknown. A module publishes its state
// when it changes, so how old the value itself is says nothing (a roof that stays parked for a day is fine).
const ROOF_STALE_S = 10 * 60

// What is said about a site, on its card and on its overview: module health, local time and day or night, observation,
// weather and roof, each with how old it is.
export function useSiteStatus(props: { card: SiteCard; site: SiteInfo | undefined; now: number }) {
  const name = computed(() => useSiteList().findSite(props.card.domain)?.label || props.site?.name || props.card.domain)
  const counts = computed(() => props.card.counts.value)
  const error = computed(() => props.card.error.value)
  const stale = computed(() => props.card.stale.value)
  const age = computed(() => {
    const at = props.card.fetchedAt.value
    return at === null ? '' : formatAge((props.now - at) / 1000)
  })
  // The card's own message already covers a site where every host failed, so the hosts are listed only when some answered.
  const unreadable = computed(() => (error.value ? [] : props.card.hosts.value.filter((h) => h.error !== null)))

  // What is behind the "failed" count: host (only when the site has several) and module.
  const failedModules = computed(() => {
    const hosts = props.card.hosts.value
    return hosts.flatMap((h) =>
      h.problems.map((p) => ({ key: `${h.name}/${p.name}`, host: hosts.length > 1 ? h.label : '', name: p.name, status: p.status })),
    )
  })

  const place = computed(() => {
    const location = props.site?.location
    if (!location) return null
    const date = new Date(props.now)
    let time = ''
    try {
      time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: location.timezone }).format(date)
    } catch {
      return null
    }
    const phase = dayPhase(sunAltitude({ latitudeDeg: location.latitude, longitudeDeg: location.longitude }, date))
    const icon = { day: 'bi-sun', twilight: 'bi-sunset', night: 'bi-moon-stars' }[phase]
    return { time, phase, icon }
  })

  function clock(ms: number): string {
    const zone = props.site?.location?.timezone
    return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', ...(zone ? { timeZone: zone } : {}) }).format(ms)
  }

  // What the telescope does when it is nothing this user may see by name. Only known for an account without web-admin.
  const busy = computed<string | null>(() => {
    const t = props.card.telescope.value
    if (!t || (props.now - t.at) / 1000 > TELESCOPE_STALE_S || t.until === null) return null
    const passed = t.until <= props.now
    if (t.state === 'reserved') return passed ? null : `Reserved until ${clock(t.until)}`
    // The end of an observation is an estimate: it can take longer.
    return (t.task ? `Now: ${t.task.name}` : 'Observing for another project') + (passed ? '' : ` (until ${clock(t.until)})`)
  })

  // The portal's running or next observation, in the site's time zone (the viewer's without a location).
  const observationLine = computed<{ text: string; tone: 'muted' | 'warning' } | null>(() => {
    if (!props.card.hasPortal.value) return null
    const problem = props.card.portalError.value
    if (problem === 'noAccess') return { text: `No portal access for your account at ${name.value}.`, tone: 'warning' }
    // A login that has ended is said once, on the hub's sign-in card.
    if (problem === 'signedOut') return null
    const o = props.card.observation.value
    if (!o) return problem ? { text: 'Observation: no answer.', tone: 'muted' } : null
    const label = (part: { name: string | null; task: string }): string => part.name ?? part.task
    let text: string
    // What was cached can be old by now: it only counts as running while it is.
    if (o.current && isRunning(o.current, props.now)) text = `Now: ${label(o.current)} (until ${clock(o.current.end)})`
    else if (o.next) text = `${busy.value ? `${busy.value}, next: ` : 'Next: '}${label(o.next)} at ${clock(o.next.start)}`
    else if (busy.value) text = busy.value
    // Non-superusers only see public projects and their own.
    else text = o.superuser === false ? 'No observation visible to you' : 'No observation planned'
    if (problem) text += ` (no answer, last data ${formatAge((props.now - o.at) / 1000)})`
    return { text, tone: 'muted' }
  })

  // The weather API's verdict, with how old it is (the station's own time, not when we asked) and, if the
  // last attempt failed, how old what is shown is.
  const weatherLine = computed<{ text: string; tone: 'good' | 'bad' | 'muted' } | null>(() => {
    if (!props.card.hasWeather.value) return null
    const w = props.card.weather.value
    const failed = props.card.weatherError.value
    if (!w) return failed ? { text: 'Weather: no answer.', tone: 'muted' } : null
    let text: string
    let tone: 'good' | 'bad' | 'muted'
    if (w.good === null) {
      text = 'Weather: no verdict'
      tone = 'muted'
    } else if (w.good) {
      text = 'Weather: good'
      tone = 'good'
    } else if (w.noData) {
      text = 'Weather: no data'
      tone = 'muted'
    } else {
      text = w.bad.length ? `Weather: bad (${w.bad.join(', ')})` : 'Weather: bad'
      tone = 'bad'
    }
    // A station that stopped reporting says nothing about the sky now.
    const reported = w.time ?? w.at
    const olds = (props.now - reported) / 1000
    const old = olds > WEATHER_STALE_S
    if (old) text += `, last reading ${formatAge(olds)}`
    if (failed) text += ` (no answer, last data ${formatAge((props.now - w.at) / 1000)})`
    return { text, tone: old ? 'muted' : tone }
  })

  // One line per roof module (with its name when the site has several). Closed is good, an error is bad,
  // open and moving are plain, and a state that is missing or that we could not read lately says so, uncoloured.
  const roofLines = computed(() => {
    const roofs = props.card.roofs.value
    return roofs.map((r) => {
      const olds = (props.now - r.at) / 1000
      const status: RoofStatus = r.motion === null || olds > ROOF_STALE_S ? 'unknown' : roofStatus(r.motion)
      const tone = { closed: 'text-success', open: 'text-warning', moving: 'text-light', error: 'text-danger', unknown: 'text-muted' }[status]
      const label = roofs.length > 1 ? `Roof ${r.name}` : 'Roof'
      const text = status === 'unknown' ? `${label}: unknown (${formatAge(olds)})` : `${label}: ${status}`
      return { key: `${r.host}/${r.name}`, text, tone }
    })
  })

  const message = computed(() => {
    switch (error.value?.kind) {
      // Most users have no admin access: nothing to say, its pages are left out (siteNav.ts).
      case 'forbidden':
        return ''
      case 'signedOut':
        return 'Sign in to see this site.'
      // The site file names an admin service, so nothing answering is the likelier reason than none.
      case 'unavailable':
      case 'timeout':
        return 'No answer.'
      case 'server':
        return error.value.message || `Server error ${error.value.status}`
      default:
        return ''
    }
  })

  return { name, counts, error, stale, age, unreadable, failedModules, place, observationLine, weatherLine, roofLines, message }
}

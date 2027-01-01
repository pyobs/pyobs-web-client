import { ref } from 'vue'
import { onHubCacheCleared } from '@/features/hub/hubCache'

// Which services of a site have refused this account, so that the app leaves their pages out. Only a refusal counts: a service
// that wasn't asked yet, or doesn't answer, keeps its pages. Kept between app starts, and cleared when the user signs out.
const KEY = 'pyobs_refused_services'

export type GatedService = 'admin' | 'pipeline'

function load(): Record<string, GatedService[]> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (typeof raw !== 'object' || raw === null) return {}
    return Object.fromEntries(
      Object.entries(raw).flatMap(([domain, list]) =>
        Array.isArray(list) ? [[domain, list.filter((s): s is GatedService => s === 'admin' || s === 'pipeline')]] : [],
      ),
    )
  } catch {
    return {}
  }
}

const refused = ref(load())

function save(next: Record<string, GatedService[]>): void {
  refused.value = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // A full or blocked storage only means the next start asks again.
  }
}

export function isRefused(domain: string, service: GatedService): boolean {
  return refused.value[domain.toLowerCase()]?.includes(service) ?? false
}

export function setRefused(domain: string, service: GatedService, value: boolean): void {
  if (isRefused(domain, service) === value) return
  const key = domain.toLowerCase()
  const others = (refused.value[key] ?? []).filter((s) => s !== service)
  save({ ...refused.value, [key]: value ? [...others, service] : others })
}

// A removed site.
export function forgetAccess(domain: string): void {
  const { [domain.toLowerCase()]: _gone, ...rest } = refused.value
  save(rest)
}

onHubCacheCleared(() => save({}))

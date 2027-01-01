import { ref } from 'vue'

// Whether this app on this phone gets notifications: a switch for all of them and one per site. They are about the app, so they are kept here. What the
// account wants to be told about is kept by the senders, and doesn't change with them.

const KEY = 'pyobs_push_off'

function read(): { all: boolean; sites: string[] } {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { all?: unknown; sites?: unknown } | null
    return { all: raw?.all === true, sites: Array.isArray(raw?.sites) ? raw.sites.filter((s): s is string => typeof s === 'string') : [] }
  } catch {
    return { all: false, sites: [] }
  }
}

const saved = read()
export const phoneOn = ref(!saved.all)
export const sitesOff = ref<string[]>(saved.sites)

const store = () => localStorage.setItem(KEY, JSON.stringify({ all: !phoneOn.value, sites: sitesOff.value }))

export const siteOn = (domain: string): boolean => !sitesOff.value.includes(domain)
export const wanted = (domain: string): boolean => phoneOn.value && siteOn(domain)

export function setPhoneOn(on: boolean): void {
  phoneOn.value = on
  store()
}

export function setSiteOn(domain: string, on: boolean): void {
  const others = sitesOff.value.filter((d) => d !== domain)
  sitesOff.value = on ? others : [...others, domain]
  store()
}

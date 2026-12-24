import type { SiteInfo } from '@/utils/siteInfo'

// The webcams of a site: `webcam` entries of its pyobs.json. Public images, no login and never a token. Times in
// seconds. See specs/plans/2026-12-24-webcams-in-app.md.

// `interval`: how often a new image is worth asking for.
export type Webcam = { name: string; url: string; interval: number }

export const DEFAULT_INTERVAL = 30
const MIN_INTERVAL = 5
const MAX_DELAY = 300

export function webcamsOf(site: SiteInfo | undefined): Webcam[] {
  return (site?.services ?? [])
    .filter((s) => s.type === 'webcam')
    .map((s, i) => ({ name: s.name ?? `Webcam ${i + 1}`, url: s.url, interval: Math.max(MIN_INTERVAL, s.interval ?? DEFAULT_INTERVAL) }))
}

// What can be chosen on the screen, for all cameras. 0: only with the button.
export const CHOICES = [
  { seconds: 0, label: 'Off' },
  { seconds: 10, label: 'Every 10 s' },
  { seconds: 30, label: 'Every 30 s' },
  { seconds: 60, label: 'Every 1 min' },
  { seconds: 300, label: 'Every 5 min' },
]

// How often a camera is really asked: never more often than it is worth. Null: not at all.
export const intervalOf = (choice: number, webcam: Webcam): number | null => (choice === 0 ? null : Math.max(choice, webcam.interval))

export const intervalText = (seconds: number): string => (seconds % 60 === 0 ? `every ${seconds / 60} min` : `every ${seconds} s`)

// A camera that keeps failing is asked less often.
export const delayAfter = (interval: number, failures: number): number =>
  failures < 3 ? interval : Math.max(interval, Math.min(interval * 2 ** (failures - 2), MAX_DELAY))

// A new address every time, otherwise the browser takes the image it has.
export function freshUrl(url: string, now: number): string {
  const fresh = new URL(url)
  fresh.searchParams.set('t', String(now))
  return fresh.href
}

const key = (domain: string): string => `pyobs_webcams_interval_${domain.toLowerCase()}`

export function loadChoice(domain: string): number {
  const stored = localStorage.getItem(key(domain))
  return CHOICES.find((c) => String(c.seconds) === stored)?.seconds ?? DEFAULT_INTERVAL
}
export const saveChoice = (domain: string, seconds: number): void => localStorage.setItem(key(domain), String(seconds))
// With the site: see EditSiteView.vue.
export const removeWebcamChoice = (domain: string): void => localStorage.removeItem(key(domain))

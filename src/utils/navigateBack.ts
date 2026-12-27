import type { Router } from 'vue-router'

// The "Back" buttons of the site pages. The buttons and Android's back share one history, so a button goes back in it
// where that leads to the right page, and otherwise replaces the current page. It never adds a step, so the two can't
// send the user round in circles.

const pathOf = (path: string): string => path.split(/[?#]/)[0] ?? ''
const previous = (): string | null => (typeof window.history.state?.back === 'string' ? window.history.state.back : null)

// Pages of one site. They are left for the overview (or the page outside the site they were opened from), not for each other.
const SITE_PAGE = /^\/(site|xmpp|logs|portal|reduction|admin|webcams|site-weather)\//
// The sign-in on the way to a page is no page to go back to.
const SIGN_IN = /^\/(account|auth)(\/|$)/

export const overviewPath = (domain: string): string => `/site/${encodeURIComponent(domain)}`

// From a detail page to the page it belongs to. `also`: another page it can be opened from.
export function goUp(router: Router, parent: string, also?: string): void {
  const back = previous()
  if (back !== null && (pathOf(back) === pathOf(parent) || (also !== undefined && pathOf(back) === pathOf(also)))) router.back()
  else void router.replace(parent)
}

// Whether the last page is one below `path`.
export const cameFromBelow = (path: string): boolean => previous()?.startsWith(`${path}/`) ?? false

// From the main page of a service: to where it was opened from (the overview, the menu of the XMPP part), else to `fallback`.
export function leave(router: Router, fallback: string): void {
  const back = previous()
  const usable = back !== null && !SIGN_IN.test(pathOf(back)) && (!SITE_PAGE.test(back) || pathOf(back) === fallback)
  if (usable) router.back()
  else void router.replace(fallback)
}

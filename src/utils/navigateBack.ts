import type { Router } from 'vue-router'
import { goBackBy } from '@/utils/historyPaths'

// The "Back" buttons of the site pages. The buttons and Android's back share one history, so a button goes back in it
// where that leads to the right page, and otherwise replaces the current page. It never adds a step, so the two can't
// send the user round in circles.

const pathOf = (path: string): string => path.split(/[?#]/)[0] ?? ''
const previous = (): string | null => (typeof window.history.state?.back === 'string' ? window.history.state.back : null)

// Pages of one site. They are left for the overview (or the page outside the site they were opened from), not for each other.
const SITE_PAGE = /^\/(site|xmpp|logs|portal|reduction|admin|webcams|reservations|site-weather)\//
// The sign-in on the way to a page is no page to go back to.
const SIGN_IN = /^\/(account|auth)(\/|$)/

export const overviewPath = (domain: string): string => `/site/${encodeURIComponent(domain)}`

// From a detail page to the page it belongs to. `also`: other pages it can be opened from.
export function goUp(router: Router, parent: string, ...also: string[]): void {
  const back = previous()
  if (back !== null && [parent, ...also].some((path) => pathOf(back) === pathOf(path))) router.back()
  else void router.replace(parent)
}

// From a list with its detail next to it: both are left at once. After rotating a tablet the list (`own`) can also be in the history below the
// detail, and would come up again with Android's back.
export async function leaveSplit(router: Router, own: string, parent: string, ...also: string[]): Promise<void> {
  for (;;) {
    const back = pathOf(previous() ?? '')
    if (back !== own && !back.startsWith(`${own}/`)) break
    const position: unknown = window.history.state?.position
    await goBackBy(router, 1)
    // Refused
    if (window.history.state?.position === position) return
  }
  goUp(router, parent, ...also)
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

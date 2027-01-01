import type { Router } from 'vue-router'
import { goBackBy } from '@/utils/historyPaths'

// The "Back" buttons of the site pages. The buttons and Android's back share one history, so a button goes back in it
// where that leads to the right page, and otherwise replaces the current page. It never adds a step, so the two can't
// send the user round in circles.

const pathOf = (path: string): string => path.split(/[?#]/)[0] ?? ''
const previous = (): string | null => (typeof window.history.state?.back === 'string' ? window.history.state.back : null)

// Pages of one site. They are left for the overview (or the page outside the site they were opened from), not for each other.
const SITE_PAGE = /^\/(site|xmpp|events|shell|logs|portal|reduction|admin|webcams|reservations|site-weather)\//
// The sign-in on the way to a page is no page to go back to.
const SIGN_IN = /^\/(account|auth)(\/|$)/

export const overviewPath = (domain: string): string => `/site/${encodeURIComponent(domain)}`

// From a detail page to the page it belongs to. `also`: other pages it can be opened from.
export async function goUp(router: Router, parent: string, ...also: string[]): Promise<void> {
  const back = previous()
  if (back !== null && [parent, ...also].some((path) => pathOf(back) === pathOf(path))) await goBackBy(router, 1)
  else await router.replace(parent)
}

// From a list with its detail next to it: both are left at once, `leaveIt` does the last step. After rotating a tablet the list (`own`, and
// its details below `details`) can also be in the history below the detail, and would come up again with Android's back.
export async function leaveSplit(router: Router, own: string, leaveIt: () => Promise<void>, details = `${own}/`): Promise<void> {
  for (;;) {
    const back = pathOf(previous() ?? '')
    if (back !== own && !back.startsWith(details)) break
    const position: unknown = window.history.state?.position
    await goBackBy(router, 1)
    // Refused
    if (window.history.state?.position === position) return
  }
  await leaveIt()
}

// Whether the last page is one below `path`.
export const cameFromBelow = (path: string): boolean => previous()?.startsWith(`${path}/`) ?? false

// From the main page of a service: to where it was opened from (the overview, the menu of the XMPP part), else to `fallback`.
// `below`: also to the pages below this path, for a detail next to its list that was opened from one of them.
export async function leave(router: Router, fallback: string, below?: string): Promise<void> {
  const back = previous()
  const usable = back !== null && !SIGN_IN.test(pathOf(back)) && (!SITE_PAGE.test(back) || pathOf(back) === fallback || (below !== undefined && back.startsWith(below)))
  if (usable) await goBackBy(router, 1)
  else await router.replace(fallback)
}

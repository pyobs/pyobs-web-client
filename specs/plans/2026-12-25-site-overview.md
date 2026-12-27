# Site overview with a bar of services

Status: **implemented** (2026-12-25), released in 0.27.0.

Tim, 2026-12-25: no buttons on the site cards, a tap opens an overview of the site, with a bar at the bottom that has an icon for
every service.

## Decisions

- **Cards** only say how the site is. No buttons, and the weather line is no longer its own button. A tap opens the overview
  (before: the admin page).
- **Overview** (`/site/:domain`, app only, Keycloak login): observation, last observation, weather, roof, modules. Each line with
  a page of its own leads there. (Changed on 2026-12-27, see [2026-12-27-modules-page.md](2026-12-27-modules-page.md):)
  "Connect to modules" is a button here, not in the bar: it is no service and leads to the XMPP
  part, which has its own bar.
- **Bar:** Overview, Portal (schedule, with "Tasks" at the top), Archive (last observations), Weather, Webcams, Admin. Only what the
  site file names. Six is the limit at 360 px (60 px each), a seventh service needs a "More" entry.
- **Where:** on the main page of each service. Not on detail pages (task, frames, module, logs, a large webcam). Only for sites on
  the hub, so not in the web version.
- **Back:** from a service to the overview, from there to the hub. Going from service to service replaces the page. A page
  opened from the menu of the XMPP part leads back to that menu. The buttons use the same history as Android's back and never add
  a step (`src/utils/navigateBack.ts`).
- The clock button in the schedule is gone. Without an archive the last observations are reached from the overview.

## Work

- [x] `siteStatus.ts` (what card and overview say), `siteNav.ts` (entries), `SiteNav.vue`, `SiteOverviewView.vue`, `navigateBack.ts`.
- [x] Cards without buttons, back buttons of all site pages.
- [x] Unit tests (entries, back), browser tests (card, overview, bar, back, opened directly).
- [x] Phone test with live data of MONET North.

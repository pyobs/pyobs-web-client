# Plan: Schedule of a night in the app, time running down

Status: **implemented** (2026-12-24), released in 0.25.0. Checked on an Android phone with MONET North's portal.

Repos: pyobs-web-client only. No change in pyobs-portal.

Builds on `2026-12-11-portal-task-editor-full.md` (portal API in the app, boundary rules of ADR 0005).

## Goal

The schedule from the portal's dashboard in the app: what a telescope did, does and will do in one night, readable
and scrollable on a phone. Time runs down instead of sideways (Tim, 2026-12-24).

Not in this version: the dashboard's counters and project table, canceling from the timeline (it is on the task
page), zoom, several sites in one timeline, the web build (like the other portal screens, app only).

## Today (checked 2026-12-24, portal 2.8.56 and the MONET North database)

- The portal's page (`dashboard.js`) shows local noon to noon with one row per project, twilight bands, a line for now, and
  previous/next/Tonight. It reloads every 30 s and moves on to the next night after sunrise.
- Shown: completed, in progress, pending that are not over. Failed and aborted only for past nights.
- **Most rows are canceled ones.** Night of 19 December at MONET North: 1384 rows, 1341 of them canceled. The next one: 1949 and
  1910. The portal sends 500 per page and `dashboard.js` loads them all, then drops them. The app must
  filter by `state` in the request.
- What is left is small: 2 to 37 completed per night, 33 pending for the current one. No two of them overlap.
- **Many are very short.** Typical: an autofocus of 2.4 min (3.4 min planned) every 18 min, between targets of 15 to 48 min. Often
  the next one starts at the second the last one ends.
- Calibrations run in daylight: darks from 21:51 to 23:32 UT, and from 14:00 to 17:21 UT, after sunrise.
- `tasks/` leaves out inactive tasks unless `all=true`. Without it, old observations have no name and no project.
- `site/` has latitude and longitude, both can be null.

## Screen

Route `/portal/:domain/schedule`, `needs: ['keycloak']`, standalone, app only. Opened with "Schedule" on the site card (next to
"Tasks") and in the header of the task list.

```
 [Back]  Schedule · MONET North     [refresh]
 [<]     Tonight, 23 Dec, UTC            [>]
 --------------------------------------------
 01  |  Auto focus                      done
     |
     |  Test field                      done
     |  01:31 to 01:47
     |  Auto focus                   running
 =============================== now 01:49 ==
 02  |  HIP 118201
     |  01:55 to 02:35
     |  Auto focus
```

- **Header** stays at the top: night with previous, next, and "Tonight" once another night is shown. The date is that of
  the evening at the telescope. All targets 44 px. "Tonight" moves on to the next night at sunrise, as in the portal. If something
  of the last night is still running or planned, a line below the header says so and leads there (question 1).
- **Hours** on the left, about 36 px wide, UTC. Background shaded by the height of the sun, in the portal's five steps.
- **Blocks** take the rest of the width: name, times if there is room, state. A stripe on the left in the project's color,
  same colors as in the portal.
- **State is never color alone:** done is dimmed with a check mark, running has a frame and "running", failed and
  aborted are red with the word, pending is plain.
- **Now:** a line across. The screen opens with it in the upper third. A "Now" button appears when it is scrolled out of view.
  A refresh never moves the view.
- **Tap a block:** panel at the bottom with name, task code, project, target, start, end, duration, state, priority, archive link
  if there is one, and "Open task". Arrows go to the previous and next observation, for when the finger hit the wrong one.
- **Back from a task** opened here leads to the same night: the night is in the address (`?night=2026-12-19`).
- **Vertical scrolling only.** No swipe between nights, it is too easy to trigger while scrolling.
- Desktop and tablet: same layout, at most 720 px wide, like the task list.

### Scale

A strict scale doesn't work: an autofocus of 3.4 min would be 5 px high. So:

- 1.5 px per minute, and a block is at least 24 px high (one text line).
- Where a block needs more than its time, the scale stretches there, for everything: hours, twilight and the now line use the
  same function from time to pixels. Order and position always stay right, only the distances are not exact.
- A block of 44 px or more (about 30 min) has a second line with its times.
- Tap area: grows into the free space above and below, up to 44 px, never over a neighbor.
- Free time in daylight longer than 1 h is folded to 40 px, with its real length written there. Free time at night is
  never folded: that the telescope has nothing to do is what one wants to see.
- Should two overlap (one running past its planned end), they are drawn side by side.

With the night of 23 December (36 observations, sun times estimated) this gives about 2200 px, 3.5 screens of a phone. The first
idea of "two to three screens" was too low. At 2 px per minute it would be 2700 px. Final value after looking at screenshots.

### Texts

- "Nothing planned or observed in this night", for a superuser.
- Everyone else sees only public projects and their own. Then the screen says "Only projects you can see", and free time isn't
  called free, someone else may be observing.
- Without coordinates in the portal: noon to noon UTC, no shading, like the portal.
- Errors as in the task list: sign in again, no access, no answer. The last data stays, with its age.

## Data

| What | Request | When |
|---|---|---|
| Observations | `observations/?state=...&end_after=<start>&start_before=<end>`, all pages | opening, every 30 s, other night |
| Rest of last night | the same with `state=in_progress,pending`, `end_after=<now>`, `start_before=<start>` | with every refresh of "Tonight", from sunrise to noon |
| Names, projects | `tasks/?all=true`, all pages | opening, manual refresh, and once when an unknown task shows up |
| Project colors | `projects/` | with the tasks |
| Coordinates | `site/` | opening |
| Superuser or not | `me/` | opening |

- The next request 30 s after the last answer, not on a fixed clock. Paused in the background, slower after errors, stopped after
  401 or 403. An answer for a night no longer shown is dropped.
- A pending observation whose end has passed is hidden, as in the portal.
- Observations are shown as soon as they are there, with the task code until the names arrive. `tasks/` carries whole scripts,
  so it is the slow one and is not repeated every 30 s.

## Work

One PR.

- [x] `src/features/portal/night.ts`: noon to noon at the site, steps by one night, sun levels (0.833, 6, 12, 18 degrees below the
      horizon), date label. No import from `utils/` (ADR 0005).
- [x] `src/features/portal/timeline.ts`: time to pixels with minimum height and folding, hour marks, bands, blocks, tap
      areas, side by side. Pure functions.
- [x] `src/features/portal/observations.ts`: keep `task` in an observation. `api.ts`: `listNight`, all pages of tasks,
      `fetchSite` with the coordinates.
- [x] `src/features/portal/useSchedule.ts`: loading, refresh, nights. Adapter and pause are passed in.
- [x] `src/components/portal/NightTimeline.vue`, `ObservationPanel.vue`; `src/views/PortalScheduleView.vue`, the route, the two
      buttons.
- [x] Unit tests. Night: east and west longitude, change of year, polar day, no coordinates, sunrise with and without a rest of
      the last night. Timeline: the real nights of 19 and 23
      December, blocks without a gap, folding, overlap, time to pixels never goes backwards. Loading: state filter in
      the request, second page, late answer for another night, unknown task, pause, 401.
- [x] Playwright with a mocked portal, in `e2e/hub.spec.ts`: opens at now, other night and back, tap to panel to task, view stays
      on refresh, no access.
- [x] CHANGELOG, `specs/design/integrated-site-services.md`.

## Mobile and desktop

- [x] Screenshots at 360x640, 390x844, landscape and 1280 px, with the two real nights. 1.5 px per minute and 24 px are
      readable and stay.
- [x] Phone with real data from MONET North: scrolling, tapping an autofocus, other nights, task and back, refresh, back from
      the background. After a new plan the portal has only its first observation for some time, so the night looks
      empty until the scheduler has written the rest.
- [ ] Large system font.

Main risk: rows of short blocks being too dense to read or hit. If 24 px is not enough, consecutive runs of the same task could
be folded into one block ("Auto focus, 5x"), but that hides when they ran, so not in the first version.

## Open questions for Tim (answered by the go-ahead: as recommended)

1. **"Tonight" after sunrise:** the portal moves on to the next night then (`14f8a0e`, 2026-12-20), but calibrations of the
   last night can still run: on 24 December dark frames are planned from 14:00 to 17:21 UT. Recommendation: move on at sunrise
   like the portal, plus a line "Still running from last night: darkbias2" that leads there.
2. **Failed and aborted also for the current night?** The portal shows them only for past nights. Recommendation: yes, on a phone that
   is what one wants to know. It was one in the last week, so no clutter.
3. **UTC?** Recommendation: yes, like the portal's timeline and the logs. The site card uses the site's local time.

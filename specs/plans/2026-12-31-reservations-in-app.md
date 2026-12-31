# Plan: Reservations in the app

Status: **implemented** (2026-12-31), released in 0.32.0. Tested on an Android phone with the 50cm's portal: create, change, delete.

Repos: pyobs-web-client, pyobs-portal (`created_by` instead of `contact`), and one line in the 50cm's site file.

## Goal

See, create, change and delete a telescope's reservations (public nights, students) in the app, on a page of its own
with its own entry in the site's bar (Tim, 2026-12-31). Until now they are only on the portal's website. Reserved time is also
marked in the night timeline of the Portal page.

Only for sites that use reservations, at the moment the IAG 50cm. Other sites see no change.

Not in this version: repeating reservations, notifications, the status of the cameras (the page only links to the handover
page), the web build (app only, like the other portal pages; the portal's website has its own page).

## Today (checked 2026-12-31)

- `reservations/` lists current and future ones, with `?all=true` past ones too. Pages of 100, sorted by start.
  `reservations/<id>/` for PATCH and DELETE.
- Fields: `id`, `start`, `end`, `reason` (200 characters at most), `cameras_unplugged`, and read-only `created_by`, `blocked_start`,
  `blocked_end`. The portal calculates the blocked time (45 min of warm-up if cameras are unplugged).
- Everyone logged in may read. `me/` has `can_manage_reservations` for admins and the role `portal-reservations`.
- A portal with reservations switched off answers with an empty list, not an error, so the app can't tell "off" from "none".
- The app's requests know GET, POST and PATCH only. A DELETE answers 204 without a body, which `request()` would report as
  "unknown".
- The bar has up to 8 entries of at least 56 px and scrolls sideways. The 50cm has 7 now, 392 px, so it already just doesn't
  fit on a phone of 390 px.

## Decisions

1. **The site file says whether a site has reservations:** `"reservations": true` on its `portal` service. The bar is built from this
   file without asking a service, so the entry is there at once and offline. The alternative, a flag in the portal's `site/`,
   needs a portal release, a request before the bar is complete, and a cache. Price: a second switch next to
   `RESERVATIONS_ENABLED`. If only the site file is set, the page is empty and nobody can add anything. Older apps ignore the
   field.
2. **Times are entered in the phone's time zone**, UTC next to it, like on the website (Tim, 2026-12-31). Risk: someone who is
   travelling enters 20:00 and gets another time at the telescope. So if the phone's offset differs from the site's at that
   date, the form and the list also show the time at the telescope. The timeline stays in UTC.
3. **Handover is a link only** (Tim, 2026-12-31), no status on this page.
4. **No contact field:** the portal knows who made a reservation and shows that (Tim, 2026-12-31). For someone else in charge there is the reason. The
   portal without `contact` has to run before the app is released, the old one refuses a reservation without it.

## Page

Route `/reservations/:domain`, `siteTab: 'reservations'`, `needs: ['keycloak']`, standalone, app only. Bar entry right after Tasks:
label "Reserved" ("Reservation" is too wide for 56 px), icon `bi-bookmark`. The bar is grouped by function, not by service (Tim, 2026-12-31): "Portal" became "Schedule" and "Tasks",
and Logs moved next to Overview.

```
 [Back]  Reservations · IAG 50cm   [refresh] [+]
 -----------------------------------------------
 NOW
 Public night
 Thu 14 Jan, 19:00 to 22:00  (18:00 to 21:00 UTC)
 Cameras will be unplugged, blocked from 18:15
 Reserved by thusser
 [Handover]                             [Change]

 NEXT
 ...
 [Show past reservations]
```

- One card per reservation, the current one first and marked "Now", also during the warm-up ("Warming up").
- "Blocked from" is `blocked_start`, shown only if it differs from the start. Never calculated in the app.
- **Handover** only on a current or the next reservation with unplugged cameras. Connected to the site's modules: opens the
  module with `IHandover` (`site-account`, tab `handover`). Not connected, or more than one such module: the
  Modules page. Connected and no such module: no button.
- **Without the right to manage:** the same list without "+" and "Change".
- Past ones only on request, newest first, "Show more" after 100, without buttons.
- Texts: "No reservations." Errors as on the schedule page: sign in again, no access, no answer (the last data stays, with its age).
- Refreshed every 60 s while open, paused in the background. Never while the form is open.

### Form

On the same page, for new and existing ones (`?edit=new`, `?edit=<id>`, so that Android's back button closes it).
  The bar is hidden meanwhile, so that a wrong tap doesn't lose what was typed.

- Start and end (`datetime-local`), reason, "Cameras will be unplugged" (on by default, as in the portal). The UTC times
  are below the fields and follow the input.
- A new one starts empty except for the checkbox. Entering a start proposes an end 3 h later as long as the end is untouched.
- Checked in the app: all fields filled, end after start. Everything else (past, overlap) is the portal's answer, shown at its field or
  above the buttons.
- PATCH sends only what was changed: an existing reservation that has already begun can still get another end.
- Times that don't exist or exist twice when the clocks change: the UTC line shows what will be saved.
- **Delete** with a second tap (`useConfirmArm`). For a current reservation the button says "End and delete?", because the robot may
  start again.
- **No answer to a write** (timeout): the list is read again and the form says that it may have been saved. Never sent again by
  itself.

## Timeline

- Reserved time is a hatched band over the full width, behind the observations and not a column next to them: a running task isn't
  aborted, so the two can overlap. The warm-up before it is hatched more lightly.
- Label "Reserved: Public night" at its top, "Warm-up" in the part before. Text and hatching, never color alone. A tap opens the
  Reservations page.
- Starts and ends become fixed points of the scale. At least 24 px high, like a block. Daylight that is reserved and longer than
  1 h is folded as before, but the fold says "6 h reserved" instead of "free".
- "Nothing planned or observed in this night" isn't shown in a night with a reservation.
- Read with every refresh of the schedule, only at sites with reservations. Past nights need `?all=true`. No answer: no
  bands and a line "Reservations could not be loaded", the schedule itself is not affected.

## Work

One PR in pyobs-web-client:

- [x] `utils/siteInfo.ts`: `reservations` of a `portal` service, only `true` counts.
- [x] `features/hub/siteNav.ts`: tab `reservations`, only with a portal that may get the token. Route.
- [x] `adapter.ts`, `keycloakFetch.ts`, `api.ts`: DELETE, 204 without a body is a success, no answer is "unknown".
- [x] `features/portal/reservations.ts`: parsing, order, current/warming up/past, local time to UTC and back, changed fields. No
      import from the rest of the app (ADR 0005), no Vue.
- [x] `api.ts`: list (all pages for the timeline), create, change, delete. `parseMe`: `canManageReservations`, false if missing.
- [x] `views/ReservationsView.vue`, `components/portal/ReservationCard.vue`, `ReservationForm.vue`.
- [x] `timeline.ts`, `NightTimeline.vue`, `useSchedule.ts`: the bands.
- [x] Unit tests: site file, bar with and without the field, parsing, both clock changes, phone in another time zone, PATCH with
      changed fields only, DELETE with 204/403/404/timeout. Timeline: overlap with a running observation, folded daylight, over
      noon into the next night, shorter than 24 px, time to pixels never goes backwards.
- [x] Playwright with a mocked portal: list with and without the right, create, overlap error, change, delete, handover link
      connected and not, back button closes the form, site without reservations has no entry.
- [x] CHANGELOG, `specs/design/integrated-site-services.md` (site file field, page).

Before the release: the new pyobs-portal on iag50srv.

Then, after the release:

- [ ] MONET config repo: `"reservations": true` in `iag50/iag50srv/nginx/html/.well-known/pyobs.json`, pull on iag50srv.
- [ ] Test on the phone with the 50cm: create, change, delete, one user without the right.

## Mobile and desktop

- [x] Screenshots at 360x640, 390x844, landscape and 1280 px (at most 720 px wide, like the schedule).
- [x] The bar with 9 entries at 360 px: "Reserved" is readable and the active entry scrolls into view.
- [x] Form with the keyboard open: the save button can be reached, the native date picker works on Android.

The bar stays as it is, without grouping entries: scrolling sideways is fine (Tim, 2026-12-31).

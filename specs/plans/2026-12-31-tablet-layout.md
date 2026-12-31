# Plan: Tablet layout

Status: **in progress**. All steps are implemented (2026-12-31), released in 0.33.0. Open: the unticked checks below.

Repos: pyobs-web-client only.

## Goal

Use the space of a tablet on the pages of a site: a navigation rail on the left instead of the bar at the bottom, and list and
detail side by side in landscape. Phones keep their layout.

Not in this plan: the old XMPP part (`AppLayout.vue`, it has a sidebar from 992 px), the web-admin pages of the web version
(`/admin/...`), a tablet build, iOS.

## Today (checked 2026-12-31)

Looked at on a Samsung SM-X520 with 0.32.0 and MONET North, 15 views in both orientations. Not connected to XMPP, so the controls of the modules
were not seen. The window is 823 x 1316 px in portrait and 1316 x 823 px in landscape.

- Most pages are at most 720 px wide, a module 800 px. In landscape that is 55 to 60 % of the width. Only Weather, Webcams and Logs use all of it.
- Schedule in landscape: with an observation selected, the panel below leaves about 3 h of the night visible.
- Overview in landscape: the latest image is cut off at the bottom, with both sides empty.
- The bar (57 px) is right above Samsung's taskbar (about 48 px).
- The pages of a module, a task, frames and a reduced night have no bar.
- The start screen in landscape has "+" in the far corner, away from the list.
- Portrait works well with one column.

In the code:

- `useBreakpoint` only knows the width (992 px). The site pages don't use it, Weather and Webcams have the same number in CSS.
- `PortalTaskView.vue` has no guard: leaving it with unsaved changes loses them, today already with "Back". The page has several
  drafts: its own `dirty` covers only name, priority, duration and active, the sections below (target, script, ...) keep their own.
- Nothing uses `pointer: coarse`, although `integrated-site-services.md` asks for it.
- `ObservationFramesView.vue` reads its id only once. The pages of a task, a module and a night follow their address.

## Decisions

1. **The size of the window decides, not the device.** This also covers Android's split screen and a browser window.

   | Layout | Window | Navigation | Content |
   |---|---|---|---|
   | phone | everything else | bar at the bottom | as today |
   | rail | from 768 x 600 px | rail, 80 px | one column |
   | split | from 992 x 600 px | rail, 80 px | list 340 px, detail in the rest |

   The height keeps a phone in landscape on the phone layout. In portrait the tablet has 743 px next to the rail, more than the 720 px
   of a page today.
2. **Side by side from 992 px, not 768 px** as `integrated-site-services.md` says: at 800 px there would be only 380 px left for the detail.
   This also replaces its "Tablets are used like a big phone".
3. **The on-screen keyboard must not change the layout.** It can make the window lower than 600 px in landscape. While a text field has
   the focus, a change of the height alone is ignored. Whether the WebView shrinks at all has to be tested first.
4. **Addresses stay as they are.** The detail becomes a child route of its list, so links, push notifications and rotating keep working.
5. **Nothing is selected by itself.** Without a selection the right side says "Choose a module". Opening the first one would send requests
   nobody asked for.
6. **The rail is on detail pages too**, so that one can change the service from anywhere. Exceptions as today: a large webcam and the form of a reservation have the whole screen.

## Layout

```
 rail    list                 detail
 +-----+--------------------+--------------------------------------+
 | Ovw | [Back] Modules     | telescope                            |
 | Log | 21 running         | [ controls ]                         |
 |*Mod*| acquisition        |                                      |
 | Sch | autofocus          | PROCESS  running, up 6 h             |
 | Tsk |*telescope*         | [Restart] [Stop]                     |
 | ... | weather            | Logs ...                             |
 +-----+--------------------+--------------------------------------+
```

- List and detail scroll on their own. The selected entry is marked (`aria-current`) and scrolled into view.
- The rail has the entries of the bar in the same order, icon above label, at least 56 px high. It scrolls if they don't fit.
- In the split layout the detail has no "Back" and the module page no menu of modules, the list does both.

### Pages in the split layout

| Page | Left | Right |
|---|---|---|
| Modules | list with counts and hosts | controls and process |
| Schedule | timeline | the selected observation, instead of the panel below |
| Tasks | list with search | the task, one column. Also the form for a new one |
| Archive | last observations | frames |
| Reduction | nights | the night |
| Overview | status lines | latest image |

- **Schedule:** the timeline gets the larger part, the panel 340 px. "Open task" and "Frames" leave the page as today, "Back" leads to the same night.
- **Shell, events, settings** of a site: with the rail, Modules marked, no list.
- **Logs, Reservations, Hub, Weather, Webcams:** only the rail (the Hub has none).
- **Start screen:** from 768 px "+" is at the list instead of in the corner.

### Back

- In the split layout choosing an entry replaces the page in the history. "Back" then leads to the overview, not through everything that was tapped.
- In the other layouts it stays a step, as today.
- Rotating mixes the two. Landscape to portrait: "Back" of the detail leads to the list (`goUp` already does this). Portrait to landscape:
  the list is still in the history below the detail. `leave()` and the rail have to skip it, or Android's back shows the list again after the overview.

### Unsaved changes

- Leaving a task with changes asks "Discard changes?", with "Keep editing" as the default. It applies to every way out: another task, the rail, "Back" and Android's back.
- The same for a new task that has been started.
- Rotating doesn't ask and doesn't lose anything. For this the detail's `RouterView` stays in the same place of the template in all
  layouts, only the list is shown or not.

## Work

One PR per step, each can be released on its own.

**1. Ask before unsaved changes are lost.** Also helps phones, and has to be there before step 5.

- [x] A composable with `onBeforeRouteLeave` and `onBeforeRouteUpdate`, for `PortalTaskView.vue` and `PortalNewTaskView.vue`. After saving, or opening a
      copy, it must not ask.
- [x] The sections report their unsaved changes to the page, so that the guard knows all of them and not only the fields at the top.
- [x] Duplicating a changed task asks before the copy is made, since the copy opens at once.
- [x] Tests: "Back", Android's back, keep, discard, after saving, nothing changed.

**2. Rail.**

- [x] On the tablet the keyboard changes `innerHeight` from 823 to 440 px in landscape, so decision 3 is needed. Also when rotating with the keyboard open.
- [x] `useBreakpoint.ts`: the layout (`phone`, `rail`, `split`) next to `isCompact`, which stays for the old part, Weather and Webcams keep their 992 px in CSS.
- [x] `SiteNav.vue`: as a rail. `App.vue`: space at the left instead of `--site-nav` at the bottom, also for `SiteDetailLayout.vue`.
- [x] `siteNav.ts`: detail pages say which entry they belong to, in a `meta` field of their own. `siteTab` can't be used: it would show the bar on phones.
- [x] Overview in two columns. Start screen: "+".
- [x] From a detail page the rail first goes back to the list in the history (`utils/historyPaths.ts`), so that "Back" of the next service is the
      overview. Unsaved changes are asked about once, before the first step.
- [x] Safe areas at the left and right (camera cutout), Samsung's taskbar.
- [x] Buttons at least 44 px with `pointer: coarse`, on the site pages next to the rail. Phones keep theirs.

**3. Modules side by side.** Then try it at MONET North before going on.

- [x] `SiteSplit.vue`: list, detail, the hint without a selection.
- [x] Child routes for `site-process` and `site-account`. They inherit the `meta` of the list, so they clear `siteTab`, or phones would get the bar.
- [x] `navigateBack.ts`: see "Back" (`leaveSplit`). Android's own back still shows the list without a selection once, if the module was opened in portrait.
- [x] The list isn't mounted behind a detail on phones, or it would keep asking web-admin.
- [x] Changing the module resets "Confirm restart?" and never sends a command to the module before.
- [ ] Camera, telescope and video at 572 px (992 px window) and 896 px (tablet).

**4. Schedule.**

- [x] Panel at the side, its place is kept free without a selection. The timeline keeps its place when a selection is made or the tablet is rotated.
      A selected observation stays in view, unless somebody has scrolled away from it.

**5. Tasks, archive, reduction.**

- [x] Child routes. Search, "Inactive too" and "Load more" survive choosing a task, while the list is next to it.
- [x] A saved or new task is updated in the list. A new one is inactive, so with "Inactive too" off it is only there while it is open.
- [x] Each task and each observation gets a page of its own (`fresh` in `SiteSplit.vue`), so that an answer for the one before can't end up in it.
- [x] "Back" of a task or frames opened from the schedule or a task leads there, also next to the list.

**With each step:** CHANGELOG, `specs/design/integrated-site-services.md` ("Builds and layouts"). With step 2 the line in
`specs/steering/mobile-and-desktop.md` that a touch device can be as wide as a desktop.

## Tests

- [ ] Unit: layout at 767, 768, 991, 992 px wide and 599, 600 px high, keyboard open, phone in landscape. Back in all four cases of rotating.
- [ ] Playwright at 390x844, 844x390, 823x1316, 1316x823 and 992x700: rail or bar, never both, nothing wider than the window. Rotating keeps the selection and what was typed.
- [ ] Existing Playwright tests that run at 768 px or wider (some set 1024 to 1280 px, the others use the default size) get the rail with step 2 and
      the split layout from step 3. Go through all that use the bar or a list. The ones about the phone layout get a phone's size.
- [ ] On the SM-X520 after each step, connected to XMPP. Android split screen at half the width.
- [ ] On a phone after each step: no difference except step 1. For step 1: Android's back, by gesture and by button.

## Open

- Should the rail be hidden by a tap for a large camera image or video? Decide after step 3 on the tablet.
- Controls of a module and its process next to each other instead of below each other? 896 px could be enough. Needs a look at the connected pages.

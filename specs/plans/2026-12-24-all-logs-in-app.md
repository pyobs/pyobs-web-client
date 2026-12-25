# Plan: All Logs in the app, with short lines on a phone

Status: S (merged), C1 (merged) and C2 implemented (2026-12-24), released in 0.25.0. Not checked on a real phone or with
a real web-admin.

Repos: pyobs-web-admin (small change, first), pyobs-web-client.

Builds on `2026-12-08-web-admin-in-app.md` (admin screens, bearer API).

## Goal

web-admin's All Logs page in the app: the merged log of all modules on all hosts of a site, readable on a phone.
The app already shows the log of one module (`AdminModuleView.vue`); that screen gets the same short lines.

Not in this version: start/end time range, acknowledge and NEW badges, notifications, a level filter on the server
(see "Limits").

## Today (checked 2026-12-24)

- `GET /api/logs/` (`api_all_logs`) merges the logs of all hub hosts. Parameters: `lines` (at most 2000 per host),
  `modules` (`<host>:<module>`, comma separated, missing means all), `filter`, `before`, `since`, `until`.
  Answer: `lines` and `unreachable_hosts`.
- A Keycloak token can't call it: `api_all_logs` is not in `BEARER_ALLOWED_URL_NAMES` (`modules/middleware.py`), so 403.
- A line from the journal looks like this. `[host]` is there only when more than one host is asked:

  ```
  2026-12-24 14:02:11 [INFO] [iag50cam] (camera) basecamera.py:412 Exposure finished.
  ```

- The panel in `AdminModuleView.vue` fits about 49 characters at 390 px (estimate: 0.72rem monospace, about 6.9 px per
  character, 342 px wide). In the line above, 65 characters come before the message. So on a phone the first line
  and more is prefix, and without wrap the message is off-screen.
- `before` and `since` are inclusive, to the second. `AdminModuleView.vue` puts older lines in front without removing
  the overlap, so the line at the boundary shows twice, and "Load older lines" never goes away on the journal
  backend: the answer always has at least that line. Existing bug, fixed here.

## Short lines

Parse each line into time, level, host, module, source (`file:line`) and message, and show only what is needed.

Phone (`isCompact` of `useBreakpoint`):

```
 24 Dec 2026, UTC
 camera · iag50cam
 14:02:11 Exposure finished.
 14:02:12 Writing image to /cache/pyobs-2026
          1224-0042.fits
 telescope · iag50srv
 14:02:14 W Tracking error 1.8 arcsec
```

| Part | On the phone |
|---|---|
| Date | Only as a separator, where the day changes |
| Time | `14:02:11`, UTC like in web-admin, the separator says so |
| Level | Color, plus `W`, `E` or `C` from warning up (color alone is not enough). Nothing for info and debug |
| Module, host | A small header where the module or host changes. The host only when the site has more than one |
| `file:line` | Hidden |
| Message | Wrapped with a hanging indent, at most 3 lines, then cut with "…" |

- That leaves about 40 of 49 characters for the message.
- **Header per group, not the module in each row:** the module name would cost 10 to 20 characters in every line. In the
  worst case (every line from another module) it is one extra short row per line. The header sticks to the top.
- **Tap a line** to open it: the whole original line, wrapped, with "Copy" and "Open module". Nothing is lost, and
  it needs no hover.
- **Desktop:** one row per line: time, level, module (and host), message, source dimmed at the end. No group headers.
- A "Full lines" switch shows the original lines, wrapped. It replaces today's "Wrap" switch and is remembered.
- A line that can't be parsed is shown as it is. Parser cases: milliseconds after the time (`,123`, pyobs-core's
  file format), `[host]` in front of the time (what web-admin before 2.11.0 does with those), empty module `()`, no source
  (systemd's own lines), message with several lines (traceback in one journal entry).

## Screen

Route `/admin/:domain/logs`, `needs: ['keycloak']`, standalone, Android and web like the other admin screens. Opened with
a "Logs" button in the header of the module list.

- **One toolbar row on the phone:** text filter, level, and a "Modules" button with the number selected. The module
  selection opens below it, grouped by host, with All/None, at most half the screen high and scrolling. Targets are 44 px.
- The log fills the rest of the screen (flex, not a fixed `vh`), so there is one scrolling area only.
- **Module selection:** the *deselected* modules are stored per site, so a new module is visible by default. `modules`
  is always sent, also when all are selected: without it a hub asks its hosts for everything and those ask theirs, which
  never ends when two hosts list each other in `HUB_HOSTS`. Only modules that still exist are sent: web-admin answers 404
  for the whole request if one local module is unknown.
- **Level:** All, INFO+, WARNING+, ERROR+. Applied in the app to the loaded lines.
- **Following:** at the bottom, new lines scroll in. Scrolled up, the view stays, and a "New lines" button jumps down.
  An open line or a text selection is not touched by a refresh.
- **Hosts:** unreachable hosts are named above the log, the other hosts' lines are still shown.
- **Errors:** sign-in card (401), no access (403), network error with the last lines kept, like the module list.

## Refresh

- Every 5 s, counted from the last answer. Switch to turn it off. Paused in the background, slower after errors
  (`nextDelay`), stopped after 401 or 403.
- **Only new lines are asked for.** 300 lines are roughly 40 KB (estimate), every 5 s that would be about 30 MB per hour
  on mobile data. So: `since` = time of the newest line minus 10 s; drop the loaded lines from that time on and put the answer
  there. The 10 s catch lines that arrive late from another host. No comparing of texts, so two equal lines stay two.
- If the answer is full (300 lines), there may be a gap: it is the newest page itself and replaces everything. After a host
  was unreachable, the next refresh is a normal load, since the host has lines from before `since`.
- With the file backend, lines without a time (tracebacks) come back with every `since` answer and are sorted to the
  top. Lines before the first line with a time are dropped from refresh answers.
- Older lines: `before` = time of the oldest line, drop the loaded lines of that second, put the answer in front. Nothing new
  in the answer: "No older lines available." The view stays at the line being read, also on the module screen.
- At most 2000 lines are kept while following; the oldest go first.
- Timeout 30 s: the hub asks its hosts one after the other, up to 10 s each.

## Phase S: web-admin 2.11.0

- [x] `api_all_logs` in `BEARER_ALLOWED_URL_NAMES`.
- [x] `"all_logs"` in `features` of `api/app/`. `api_version` stays 1.
- [x] A remote host's own `unreachable_hosts` (failed search) is passed on under that host's name. Today the hub reads
      only `lines`, so a failed search there looks like "no matches".
- [x] `_LOG_TS_LEVEL_PREFIX_RE` accepts milliseconds. Today a line of the file backend (`14:02:11,123`) gets its `[host]` in
      front of the time, `merge_log_lines` then finds no time, and all lines of that host are sorted to the top.
- [x] Tests: token gets 200 on `api/logs/`, `api/log-stats/` stays 403, `features`, the forwarded error.
- [x] ruff, pyrefly, CHANGELOG.

Only the web-admin that the app talks to needs the update for the token. It asks its hosts with the hub token,
which already works.

## Phase C1: web-client, short lines

- [x] `src/features/admin/logLine.ts`: `parseLogLine`, grouping (day, module, host), merging of refreshed and older lines.
      Pure functions. `logLevel` and `olderThan` move here from `format.ts`.
- [x] `src/components/admin/LogLines.vue`: the lines for phone and desktop, tap to open, "Full lines".
- [x] `AdminModuleView.vue` uses it, without the module header. Fixes the doubled line and "Load older lines".
- [x] Unit tests: all parser cases above, grouping, merging (overlap, equal lines, gap, late line, nothing older).

Releasable without phase S. "Open module" on an open line comes with C2, the module screen doesn't need it.

## Phase C2: web-client, All Logs

- [x] `useAdminSite.ts` keeps the `features` (today they are thrown away). The "Logs" button shows only with `all_logs`.
- [x] `api.ts`: `paths.allLogs`, `parseLogs` also reads `unreachable_hosts` (optional).
- [x] `src/features/admin/useAllLogs.ts`: loading, refresh, older lines, selection.
- [x] `src/views/AdminLogsView.vue`, the route, the button in `AdminListView.vue`.
- [x] The stored selection is removed together with the site, like the hub's cache.
- [x] Unit tests: refresh and pause, selection to `modules`, no button without the feature.
- [x] Playwright, `e2e/admin.spec.ts`: merged log of two hosts, deselect a module, one host unreachable, 403.
- [x] CHANGELOG, `specs/design/integrated-site-services.md`.

## Mobile and desktop

Main risk: long messages without spaces (paths, URLs, tracebacks) pushing the page wide. They must break anywhere.
Second: the toolbar and the keyboard taking the space of the log.

- [x] Screenshots at 390x844, 360x640 and desktop, with made-up lines, among them a traceback and a long path.
- [ ] The same with real lines from a site (needs web-admin 2.11.0 there).
- [ ] On a real Android phone: filter with the keyboard open, scrolling with refresh on, Copy.

## Limits

- The level filter sees only loaded lines. With a chatty module, ERROR+ can be empty although there are errors further
  back. The screen says "in the last N lines" and offers "Load older lines". A real fix is a `level` parameter in web-admin.
- File backend: without a text filter there are no older lines (the server returns none without `since`), and tracebacks
  are not next to their error.

## Open questions for Tim (answered by the go-ahead: as recommended)

1. **Short lines on the module screen too?** Recommendation: yes, same problem there, and one component to maintain.
2. **UTC or local time?** Recommendation: UTC, as in web-admin, so times can be compared.
3. **Hide `file:line` on the phone?** Recommendation: yes, it is there after a tap.
4. **Level filter on the server now or later?** Recommendation: later, as its own change for the web page and the app.

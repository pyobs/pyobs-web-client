# Data reduction in the app

Status: **implemented** (2026-12-27), released in 0.28.0. The API is in pyobs-pipeline 2.5.0. The `pyobs.json` entries are in place at
MONET North, MONET South and IAG 50cm.

The nights reduced by pyobs-pipeline: did last night go through, and what went wrong. Read-only.

## Decided (Tim, 2026-12-27)

- Read-only first. Start, stop, reset and restart stay on the web page.
- For everyone with pipeline access, as on the web page (Keycloak group `/pyobs-pipeline`). The pipeline decides, the app shows its
  answer.
- Its own icon in the bar. The bar scrolls sideways when the icons don't fit.

## What is there

- One pipeline service for all sites, `https://pipeline.monet.uni-goettingen.de` (mc, watchtower updates it after a release). Keycloak
  client `pipeline`. The domain is under `monet.uni-goettingen.de`, which is on the login server's `token_domains`.
- Only HTML pages behind a session login. `periods/<id>/api/status/` gives JSON for one run, also with the session only. No list, no
  bearer tokens. `pyobs-auth` 2.2.0 is locked there and has `authenticate_bearer`.
- `ReductionPeriod`: one row per attempt of a site and date, with `status` (PENDING, QUEUED, RUNNING, COMPLETED,
  COMPLETED_WITH_ERRORS, FAILED, CANCELLED), `started_at`, `finished_at`, `logs`, `progress` (`calibs` with `check` and `deviates`,
  `rejected` raw frames with reason, `frames` with `total` and one item per science frame). A restart makes a new row.
- `Site.siteid` is the `SITEID` of the FITS headers, so the same `site` value as in the `archive` entry of `pyobs.json`.
- Looked up on the server on 2026-12-27 (read-only):

  | Site | State | Last two nights |
  |---|---|---|
  | `monetn` | on, after sunrise | completed, 826 and 1051 science frames, 13 and 15 masters |
  | `monets` | on, after sunrise | completed, but 0 frames |
  | `iag50cm` | switched off | PENDING, never run |

- One night at MONET North has 600 to 770 kB of log and 80 to 100 kB of progress. That is too much for a list, and for a
  phone also in one piece.
- A failed master calibration sets the status, but is not in `progress`, only in the log.

## pyobs-pipeline: API

Same shape as web-admin's app API (`BearerAuthMiddleware`, an allow list of URL names, JSON errors, never a login redirect):

- `GET /api/app/`: public. `{api_version: 1, bearer, features: ["periods"]}`.
- `GET /api/periods/?site=monetn`: the newest attempt per date, newest first, `limit` (30, at most 100) and `offset`. Per row: `id`,
  `date`, `status`, `started_at`, `finished_at`, and only counts: `frames` (done, failed, total), `masters`, `deviating`,
  `rejected`. Plus `site`: `enabled` and `next_run` (null if switched off). Unknown site: 404.
- `GET /api/periods/<id>/`: the row, all masters, rejected raw frames, *failed* science frames with their error, and the earlier attempts
  of that night. Not the frames that went well, only their number.
- `GET /api/periods/<id>/log/`: the last 200 kB from a line start, with `truncated` and the full size. `?level=warning` for only
  warnings, errors and tracebacks: the lines carry their level. The newest night at MONET North has 4211 lines, 848 of them warnings.

Rules:

- GET only, and only these names are open to a token.
- Never `input_config`, `output_config`, `period_config` or `task_id`: the first two can hold archive tokens. A test checks that no
  answer contains them. The log is shown as on the web page. Before that goes out, check once that no token gets into it
  (a failed archive request with its address, for example). That newest night has no line with "token", "authorization" or "password".
- The counts must not load `logs` (`defer`) or the frames of 30 nights into the answer. If counting from `progress` is slow, the counts
  become fields. Measure on a copy with real nights first.
- `next_run` uses astroplan (`get_next_turnover`): computed once per request for one site, its time measured, cached if above 0.2 s.
- `/api/` exempt from `LoginRequiredMiddleware`'s redirect: without a login it answers 401.

No CORS: the pages are app only, like portal and archive.

## Keycloak and site files

- Audience mapper for `pipeline` on the client `pyobs-app` (Tim, as for `archive`).
- `pyobs.json`: `{ "type": "pipeline", "url": "https://pipeline.monet.uni-goettingen.de/", "api": "https://pipeline.monet.uni-goettingen.de/api/",
  "site": "monetn" }`, `monets` for MONET South, `iag50cm` for IAG 50cm.
- `siteInfo.ts`: `pipeline` joins `archive` as a shared service that may be on another domain, `https` only. The token goes there only if
  the login server lists the domain. 0.27.0 and older ignore the entry.

## App

**Overview**, a line "Reduction", leads to the list:

- "Last night completed, 826 frames", "3 errors" in red, "running, 412 of 826", "failed" in red, "waiting, next run 15:20".
- "No frames" when a completed night had none (MONET South at the moment), so it doesn't look like data was reduced.
- "2 masters to check" in yellow, when masters deviate from other nights.
- Not on the site cards in this step: they would ask one more service per site every 30 s.

**List** (`/reduction/:domain`): one line per night with state, frames, errors, duration. The next run on top. "More" by offset. While a
night is running it is read again every 30 s, not in the background.

**Night** (`/reduction/:domain/:id`), no bar, "Back" to the list:

- State, start, end, duration, progress bar of the science frames while it runs.
- Failed frames with the error, rejected raw frames with the reason, masters (deviating ones first, with the comparison text).
- Log on demand by button, warnings first, in the line format of the module logs for small screens.
- Earlier attempts of that night, if any.

Dates: the pipeline's `date` is the local evening of the night, as in the portal's schedule. Both are shown as "Night of 24 Dec". To
check with one night at MONET North, where an evening in UTC is already the next day.

**Bar** (`SiteNav.vue`, `siteNav.ts`):

- Order: Overview, Portal, Archive, Reduction, Weather, Webcams, Admin.
- Each entry at least 56 px wide and sharing the room if all fit. Otherwise the bar scrolls sideways, without a visible scrollbar. At 360 px
  six and a half entries show, which hints at more. From 392 px all seven fit.
- The active entry is scrolled into view when the page opens. Mouse: wheel and keyboard focus scroll it too.
- From about nine entries on something has to be dropped or grouped.

Messages as for the archive (`ServiceProblem.vue`): no access, no answer, login ended. "The reduction is switched off at this site."

## Work

- [x] **0.** Audience mapper. No configured token in any stored log.
- [x] **pyobs-pipeline:** bearer middleware, four endpoints, tests (401 without a token, 403 without the group, a token opens nothing
      else, no config in any answer, sizes with a night of 1000 frames). CHANGELOG, docs. Release by Tim (`do-python-release`).
- [x] Check the API from the phone, read-only, before the pages are built.
- [x] `siteInfo.ts`: `pipeline` as a shared service. Unit tests.
- [x] `src/features/reduction/`: parsers, requests, texts. Unit tests, also for broken answers.
- [x] Bar that scrolls. Browser tests at 360 px (seventh entry reachable, active one visible) and desktop.
- [x] List, night, line on the overview. Browser tests: completed, errors, running, no frames, switched off, no access, no answer.
- [x] `pyobs.json` of MONET North, MONET South and IAG 50cm (2026-12-27), checked on a phone.
- [x] Phone test with live data (MONET North, the entry added in the app only). CHANGELOG, `specs/design/integrated-site-services.md`.

Later: restart and stop (needs a right of its own, today every member of the group may do both on the web page), from a frame in the
archive to its night, a push message when a night fails.

## Decided or found while building it

- IAG 50cm: a switched off site gets PENDING rows on purpose (pyobs-pipeline's `CLAUDE.md`). The app shows it as switched off.
- "No frames" is neutral. The pipeline can't tell a night without observations from a camera that delivers nothing.
- The warnings of a night are mostly one line per science frame ("Negative values in array", 826 of 848). The app shows a line that
  comes several times in a row once, with how often.
- Stopped runs went back to RUNNING: fixed in pyobs-pipeline 2.5.1. A worker killed hard still leaves one behind.

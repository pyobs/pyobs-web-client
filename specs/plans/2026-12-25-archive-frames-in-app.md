# Archive frames in the app

Status: **implemented** (2026-12-25), not released. For 0.27.0. The `pyobs.json` entry is deployed for MONET North.

The frames of an observation from pyobs-archive, and the last 10 observations of a site. Read-only. No images in this step.

## Decided (Tim, 2026-12-25)

- Starting point is one observation, opened from the schedule. A list of the last 10 observations as well.
- First version without thumbnails.
- The archive is linked like all other services, by an entry in the site's `pyobs.json`.
- For everyone with archive access. The archive decides who that is, the app only shows its answer.

## What is there

- One central archive for all sites: `https://archive.monet.uni-goettingen.de`. Not in any site's `pyobs.json` yet.
- The portal sends an `archive_url` with every completed, aborted or failed observation, if it has `ARCHIVE_URL` set:
  `<archive>/?start=...&end=...&OBSNUM=...` (`pyobs-portal`, `api/archive.py`), 5 minutes added on both sides. `OBSNUM` counts per
  night and site, so it only works together with the times. The app shows it as "Open in archive" (`ObservationPanel.vue`,
  `TaskObservations.vue`), which opens the browser.
- The archive's `GET /frames/` takes the same three parameters, plus `RLEVEL`, `sort`, `order`, `offset`, `limit` (at most 1000). It answers
  `{count, results}`; a frame has `id`, `basename`, `INSTRUME`, `RLEVEL`, `DATE_OBS`, `FILTER`, `OBJECT`, `EXPTIME`, `OBSTYPE`,
  `binning`, `valid` and more. `GET /frames/<id>/headers/` reads the FITS headers from the file.
- Login: token, session, or Keycloak bearer (`KeycloakAuthentication`), limited to the group `/pyobs-archive` by default.
- `monet.uni-goettingen.de` is on the login server's `token_domains`, so the app may send its token there.
- Checked live on 2026-12-25: no CORS headers for `https://client.pyobs.org` or `https://localhost`; 401 without a login.
- The portal lists observations oldest first, 500 to a page, with filters on state and time. No way to ask for the newest.

## Step 0: checked from the phone (2026-12-25, read-only)

- First 401 "Audience doesn't match". Since Tim added the audience mapper for `archive` to `pyobs-app`, the archive accepts the app's token.
- MONET North: frames found by number and time for the last 4 observations, 40 to over 100 each, raw and reduced. 0.7 to 2 s per request,
  FITS headers 0.4 s (156 entries).
- MONET South and IAG 50cm: archive switched on in the portal, but no observations in the last 60 days, so nothing to check with. In that
  time only `monetn` has sent frames to the archive.
- IAG VT: 3627 observations in 60 days, but no archive in its portal and no frames at those times in this one. So no `archive` entry there.
- Observations of the last 7 days fit one page (at most 172), so the last 10 can be cut from it.
- `obsnum` looks like `20261224-002`: night and number, without the site. Two telescopes can have the same one in the same night, and
  the archive is shared. So the site has to be in the filter as well (`SITE`). Only the portal of MONET North tells its `site_id`
  (`monetn`), and setting it elsewhere changes the codes of new tasks. So the site goes into the `pyobs.json` entry.

## Design

**Where the archive is: an `archive` service in the site's `pyobs.json`, like all others.**

```json
{ "type": "archive", "url": "https://archive.monet.uni-goettingen.de/", "api": "https://archive.monet.uni-goettingen.de/", "site": "monetn" }
```

- `site` is the `SITEID` in the FITS headers, optional. Without it the app filters by number and time only.

- The app ignores service addresses outside the site's own domain, on purpose, and the archive is on another one. `siteInfo.ts` gets an
  exception for this one type: any `https` address is read. It is only used if `mayReceiveToken` allows it, so the domains the login
  server lists decide, not the site file. Everything else keeps the strict rule.
- App versions up to 0.26.0 ignore the entry, so it can be deployed at any time.
- Frames of an observation: `frames/?start=...&end=...&OBSNUM=...&SITE=...`, the times with 5 minutes added on both sides, as the portal does it.
  The app has to read `obsnum` of an observation for that, the portal sends it already.
- No `archive` service: no "Frames" button. "Open in archive" stays as it is, it comes from the portal.

**Last observations:** `/portal/:domain/observations`, button in the header of the schedule.

```
[Back]  Last observations · MONET North    [refresh]

 M51 monitoring                  completed
 25 Dec 03:12 to 03:41 UTC · M51           >
 Auto focus                         failed
 25 Dec 01:01 to 01:06 UTC                 >
```

- Completed, aborted and failed ones, newest first. Asked for the last 7 days, then 60 if there are fewer than 10.
- A tap opens the frames. At a site without an `archive` service it leads to the task.

**Frames of an observation:** `/portal/:domain/observations/:id/frames`, from the schedule's panel ("Frames"), the last observations and the
history of a task.

```
[Back]  Frames · M51 monitoring            [refresh]
 25 Dec 03:12 to 03:41 UTC          Open in archive
 [ Reduced 12 ] [ Raw 14 ]

 03:14:07   object   V   60 s   1x1               v
   monet_n_...e91       (name, instrument, object)
   [FITS headers]
```

- Reduced first if there are any, otherwise raw. 100 at a time, "More" below.
- A row opens in place: name, instrument, object, binning. The FITS headers are asked for by a button, with a filter field.
- Not there: thumbnails, download, marking frames invalid. Invalid frames are left out, as in the archive.
- Own message for each: no access (401/403), no answer, no frames ("No frames in the archive. They may not have arrived yet.").
- Observation gone or not visible in the portal: say so.

## Needed outside the app (each with its own go-ahead)

1. **Keycloak:** audience mapper for `archive` on `pyobs-app`. **Done** by Tim, 2026-12-25.
2. **Archive, CORS:** not needed. The portal screens are only in the app, not in the web version.
3. **`pyobs.json`** of MONET North, MONET South and IAG 50cm: the `archive` entry. `SITEID` of the last two to be looked up.

## Risks

- `PROJECT_ACCESS_CONTROL` is off by default in the archive. If it is off on the live one, everyone in the group sees the frames of all
  projects. Same as on the archive's website, so nothing new, but easier to reach.
- The time window has 5 minutes on both sides. Without an `OBSNUM` (old observations) frames of the neighbours can show up. The page
  says so then.
- Headers are read from the compressed file on every request, so they may be slow. Only on demand, 30 s timeout.

## Work

- [x] **0. Check first:** bearer request from the phone app against the live archive (read-only).
- [x] Audience mapper (Tim), frames and headers checked from the phone.
- [x] `siteInfo.ts`: `archive` on another domain, `site`. Unit tests: read for this type only, `https` only, all other types still refused.
- [x] `src/features/archive/`: address, parsers, requests (`keycloakFetch`, no sign-out on a 401). Unit tests: hosts that may not get a
      token, broken frames, paging, time window.
- [x] Portal: newest 10 observations, one observation by id, `obsnum`. Unit tests.
- [x] Two views, routes, buttons in schedule, panel and task history.
- [x] Browser tests with mocked answers: reduced and raw, none, no access, no answer, headers, no archive, token only to allowed hosts,
      360 px and desktop.
- [ ] `pyobs.json` of the sites: MONET North done (2026-12-25), MONET South and IAG 50cm open.
- [x] Phone test with live data (MONET North, with the entry only in the memory of the dev app). CHANGELOG, `specs/design/integrated-site-services.md`.

Later: thumbnails (the archive makes 200 px previews from the full file on every request; needs a size option and a cache in pyobs-archive),
all frames of a night, download.

## Open questions for Tim (answered 2026-12-25: as recommended)

1. **Last observations on their own page, or on the site card?** Recommendation: own page, reached from the schedule. The card has three buttons
   already.
2. **FITS headers in the first version?** Recommendation: yes, they need no change in the archive.

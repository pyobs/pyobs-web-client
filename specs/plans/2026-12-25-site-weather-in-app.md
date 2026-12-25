# Plan: Weather of a site in the app

Status: **implemented** (2026-12-25), released in 0.26.0. Checked on a phone with live data (four sites).

Repos: pyobs-web-client. No change to pyobs-weather.

## Goal

Current and recent weather of a site on one page, from the site's pyobs-weather: is it good, why not, how close are the
values to their limits, and how did they get there.

Not in this version: periods over 24 hours, CSV export (needs a login), changing limits, a combined view of several sites,
opening the page from the Android weather widgets.

## Today (checked 2026-12-25)

- The site card shows one line from `api/current/`: good, bad with sensor codes, or no verdict.
- `WeatherView.vue` is something else: the tab of an `IWeather` module, over XMPP. The path `/weather/:jid?` belongs to it.
- The API needs no login. All three sites run pyobs-weather 2.5.0 and send `Access-Control-Allow-Origin: *`, so the web version can
  read it.

| Endpoint | Used for | Size at MONET North |
|---|---|---|
| `config/` | names, units and order of values and charts | under 2 KB |
| `current/` | verdict, `stale`, `evaluated_at`, average values | 0.6 KB |
| `sensors/` | every station's value, verdict, `since`, limits | 12 KB |
| `history/<type>/` | 5-minute mean, min and max per station | 28 to 85 KB for 24 h |
| `history/goodweather/` | changes of the verdict in 24 h, sun altitude | small |

- `history/` takes `start` and `end` (UTC). Wind at MONET North: 1 h 3 KB, 3 h 10 KB, 12 h 40 KB, 3 days 241 KB, 7 days
  562 KB. Always 5-minute steps, not compressed.
- `history/` returns stations only, the average is left out.
- `areas` in `history/` are the limits of the average. The verdict comes from the stations, and their limits can differ: wind at
  MONET South is bad above 55 km/h at the station, but `areas` says 45. So limits are taken from `sensors/`.
- A limit has two parts: bad above 45, good again only below 35. In between, the last verdict stays.
- The limit of a `Switch` evaluator (`sunalt`) is reported the wrong way round: `areas()` says bad below 0°, but the evaluator
  is good there. Left out in the app, to be fixed in pyobs-weather.
- Evaluators can also call a missing value good. So "no data" follows the value, not the verdict.
- During the day the verdict is bad because of `sunalt` (sun above the horizon) at a site that has it as a limit.
- `value` is null when a station hasn't reported within its `max_age`. There is still a verdict then: MONET South has had
  no station data since 2026-11-27 17:30 UT and is "bad". IAG50 mixes both: rain and humidity are really bad, the sky
  temperature is "bad" without a value.
- `time` in `current/` doesn't show this: it can come from the computed sun altitude, so it is fresh at MONET South too.
- The average station has a different code per site (`average`, `iag50cm_avg`) and can have limits and a verdict of its own (IAG50).
  Its values are taken from `current/`, never looked up by code.

## Page

Route `/site-weather/:domain`, name `site-weather`, standalone, app and web, no login.

```
 [Back]  Weather · MONET North
 Good  since 23:56 UT              12 s ago
 -----------------------------------------
 Wind speed              32.0 km/h
 bad above 45, good below 35             v
 Rel sky temperature    -41.0 °C
 bad above -20, good below -25           v
 Temperature              0.0 °C         v
 -----------------------------------------
 [ 3 h ] [ 12 h ] [ 24 h ]
 Good and bad   [bar, night shaded]
 Wind speed     [chart, limits shaded]
 Rel humidity   [chart, limits shaded]
```

- **Verdict:** Good, Bad with the reasons in words ("Wind speed", "Sun at 12°": the IAG VT is a solar telescope, there it is bad when the sun is low), or No data. "Since" from the last change in
  `goodweather/`, left out if older than what it returns.
- **No data** is its own state, grey, never red: a sensor with a limit has no value. If that is the only reason for "bad", the page says
  "Bad: no data from Thies weather station". `stale` from the API reads "Not evaluated since ...".
- **Values:** order and names from `config/`, sensors with a limit first. Value from the average, coloured by verdict. The limit in
  words. If stations have different limits, only the expanded view shows them.
- **Tap a value:** every station with its value, verdict and limit.
- **Charts:** those in `plot_types`, with limits first, then in the site's order. One line per station in the station's colour, limits as
  horizontal bands, tap to read off. Rain as steps. Wind direction as points, because a line would jump between 0° and 360°. A type
  without any data in the period is one grey line, not an empty chart.
- **Period:** 3, 12 or 24 hours, 24 by default, remembered per site and removed with the site. Times in UT, as in the schedule.
- **Phone:** one column. **Desktop:** values on the left, charts on the right from 992 px on.
- **Entry points:** the weather line on the site card becomes a button (44 px high), and "Weather" in the menu next to "Webcams". Only
  where the site file has a `weather` service. No fifth button on the card.
- **Site card:** says "Weather: no data" instead of "bad (...)" when every bad sensor has no value.

## Loading

- `current/` and `sensors/` every 30 s, `config/` once per visit.
- A chart is loaded when it scrolls into view, for the chosen period. A shorter period is cut from what is there.
- Every 5 minutes only the new part: `start` is the last known time. Points are merged by time, older ones dropped.
- One request at a time per endpoint, 10 s limit. After failures 30 s, then doubling up to 5 min. What is there stays, with its age.
- Paused in the background and when leaving the page. On return, everything older than its interval is loaded at once.
- Answers are checked field by field: one bad sensor or station is skipped, the rest is shown.

Estimated data: about 0.5 MB for all charts over 24 h at MONET North, then about 1.5 MB per hour, nearly all of it `sensors/`.

## Work

One PR.

- [x] `src/features/weather/api.ts`: the five endpoints with checks, through `publicFetch`.
- [x] `src/features/weather/weather.ts`: verdict with reasons, no data, limits in words, order of values and charts, merging history.
      Pure functions.
- [x] `src/features/weather/useSiteWeather.ts`: polling, pause, back-off.
- [x] Chart: horizontal bands and points in `chart.ts` and `SvgChart.vue`, both optional, so the portal's charts stay as they are. Move
      both out of `portal/`, as they are no longer only the portal's.
- [x] `src/views/SiteWeatherView.vue` with components for values and the good/bad bar, the route, removal of the stored period.
- [x] Weather line in `SiteCard.vue`, entries in `AppLayout.vue` and `MoreView.vue`.
- [x] Unit tests: verdict (good, sun only, no data only, bad and no data mixed as at IAG50, stale), both directions of limits, different limits per station, merging
      without gaps or doubles, wind direction, broken answers.
- [x] Playwright with mocked answers: good, bad, no data, one endpoint failing, period, expand, chart loaded only when scrolled to, no
      token in the requests, no entry without a weather service, 360 px and desktop.
- [x] CHANGELOG, `specs/design/integrated-site-services.md`, status of the three plans of 2026-12-24 (released in 0.25.0).
- [x] On a phone with MONET North, IAG50 (a sensor without data) and MONET South (as it is then).

## Risks

- **Small charts on a phone:** three stations and two bands at 360 px. To be judged from screenshots with real data before the rest is
  polished.
- **Older pyobs-weather:** `stale` and `limits` may be missing. Then without that part, not an error.
- **`history/goodweather/`** has only changes. With none in 24 h it returns the last one, which may be weeks old.

## Open questions for Tim (answered 2026-12-25: as recommended)

1. **24 hours as the longest period?** 3 or 7 days work through the API, but are about 2 and 4.5 MB for all charts. Recommendation: 24 hours
   now, longer ones later with coarser steps from pyobs-weather.
2. **Show the verdict "bad" during the day?** It is what pyobs-weather says and what stops the telescope. Recommendation: yes, but with the
   sun's altitude as the reason, and with the other sensors still coloured on their own.

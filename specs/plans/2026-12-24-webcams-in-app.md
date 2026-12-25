# Plan: Webcams of a site in the app

Status: **implemented** (2026-12-24), released in 0.25.0.

Repos: pyobs-web-client. Plus configuration on mn (site file, nginx), outside this repo.

## Goal

The webcams of a site on one screen, with a refresh interval and a refresh button. First site: MONET North with
`/webcams/inside` and `/webcams/allsky`.

Not in this version: video streams, history or time lapse, cameras behind a login, webcams on the site card itself.

## Today (checked 2026-12-24)

| | `inside` | `allsky` |
|---|---|---|
| Source | Axis camera through nginx | all-sky computer through nginx |
| Image | 640x480 JPEG, about 115 KB | 1776x1776 JPEG, about 870 KB (a 5.5 MB PNG until 2026-12-24) |
| New image | on every request | every 25 s |
| Reliability | 7 of 18 requests through nginx got no answer within 5 to 14 s | always answered |

- Both are public, no login. MONET South and IAG50 have nothing at `/webcams/allsky` (404).
- `inside`: requests from mn straight to the camera hang as well (2 of 8 within 4 s). They hang while connecting, so it is the
  camera or its network, not nginx. Why is not known.
- `inside` prints the wrong time into its image (1972). `allsky` prints local time.
- `allsky` at one image per minute is about 52 MB per hour, `inside` every 30 s about 14 MB.
- An added query (`?t=...`) works for both addresses. It is needed to force a new image.
- `/webcams/outside` exists in nginx, but the camera is unreachable (502). Left out.

## Site file

One entry per camera in `services` of `pyobs.json`:

```json
{ "type": "webcam", "name": "Inside", "url": "https://monet.as.utexas.edu/webcams/inside", "interval": 30 },
{ "type": "webcam", "name": "All sky", "url": "https://monet.as.utexas.edu/webcams/allsky", "interval": 60 }
```

- `name` and `interval` are optional. Without a name: "Webcam 1". `interval` is the shortest useful time between two images in
  seconds, at least 5, 30 if missing or not a number.
- The existing rule for services applies: `https`, on the site's domain or below it.
- Released apps ignore the entries: they look for the types they know. The format version stays 1.
- No login token is ever sent to a webcam.

## Screen

Route `/webcams/:domain`, standalone, app and web, no login needed.

```
 [Back]  Webcams · MONET North
 [ Every 30 s  v ]           [ Refresh ]
 ---------------------------------------
 Inside                        12 s ago
 [ image, full width               ]
 All sky                       48 s ago
 [ image, full width               ]
```

- **Phone:** images below each other, full width. **Desktop:** side by side from 992 px on, each at most as high as the window.
- **Interval:** Off, 10 s, 30 s, 1 min, 5 min. One choice for all cameras, but no camera is asked more often than its own
  `interval`; then it says so next to the name ("every 1 min"). Default 30 s. Remembered per site, removed with the site.
- **Refresh button:** all cameras at once, also below their `interval`. Disabled for a camera that is still loading.
- **Age** of each image: since the app loaded it. The time printed by the camera can be wrong.
- **Tap an image:** full screen, pinch and double tap to zoom, drag, close button, Android back closes it. It keeps refreshing
  without losing the zoom.
- **Entry points:** "Webcams" button on the site card (app), and in the menu of a connected site next to the admin entry (app and
  web). Only where the site file has webcams.
- All buttons 44 px, nothing wider than the screen.

The site card then has up to four buttons (Schedule, Tasks, Webcams, Connect). Three just fit at 360 px today, so the
row must wrap, with "updated ... ago" on a line of its own.

## Loading

- A new image is loaded out of sight and shown when it is complete. The old one stays until then, no flicker.
- Per camera one request at a time. The next one counts from the end of the last one.
- An error: one more try after 2 s, then the normal interval. After three failures in a row the interval doubles, up to 5 min. The last
  image stays, with its age and "No answer".
- Time limit 60 s per image. A shorter one would cut off `allsky` on a slow connection: a plain image element doesn't tell whether
  data is arriving. A hanging `inside` is therefore solved in nginx (below), not in the app.
- Paused in the background and while the screen is not shown. On return, images older than the interval are loaded at once.
- Only the current image of each camera is kept in memory.

## Configuration on mn (Tim, or me with his go-ahead)

- [x] `/config/north/monet/nginx/pyobs.json`: the two entries (2026-12-24, not committed in the `/config` repo there).
- [ ] nginx, `inside`: `proxy_connect_timeout 3s`, and one more try by nginx itself: the camera twice in `upstream insidecam`, with
      `max_fails=0`. Not tested yet; test on mn with 20 requests before and after. This helps every user of the address.
- [x] `allsky` as JPEG, same address (Tim, 2026-12-24). Something else fetches it regularly (two curl versions in the log) and got
      a PNG before: check that it can handle a JPEG.

The app works without the nginx change, but `inside` then often shows "No answer".

## Work

One PR.

- [x] `src/utils/siteInfo.ts`: `name` and `interval` of a service, checked.
- [x] `src/features/webcams/webcams.ts`: cameras of a site, effective interval, next delay. Pure functions.
- [x] `src/features/webcams/useWebcam.ts`: loading, retry, pause for one camera. The image loader is passed in, for tests.
- [x] `src/components/webcams/WebcamImage.vue` (list and full screen are the same element, so a refresh keeps the zoom); `src/views/WebcamsView.vue`, the route.
- [x] Button in `SiteCard.vue` with a wrapping row, entries in `AppLayout.vue` and `MoreView.vue`.
- [x] Unit tests: site file (foreign domain, http, bad interval, no name), interval below the camera's minimum, one request at a time,
      retry and slower after failures, pause and return, no request after leaving.
- [x] Playwright with mocked images: both cameras shown, button and interval load again, one camera without an answer, the other
      unaffected, full screen and back, no button without webcams, no token in the requests, 360 px and desktop.
- [x] CHANGELOG, `specs/design/integrated-site-services.md` (site file, webcams).
- [x] On an Android phone with MONET North: both images, double tap to zoom, drag, Android back, background, button.
- [ ] Pinch with two fingers on a phone.

## Risks

- **Mobile data:** about 65 MB per hour with both cameras at their defaults, only while the screen is open.
- **Memory:** a 1776x1776 image takes about 12 MB decoded, two during the change. Should be fine, to be checked on the phone.

## Open questions for Tim (answered 2026-12-24: as recommended, `inside` stays public)

1. **Default 30 s for `inside`, 1 min for `allsky`?** Recommendation: yes.
2. **App and web?** Recommendation: both, the images are public.
3. **Should `inside` stay public?** Anyone with the address can see into the dome. Behind a login, the app would have to load the images
   with a token, which plain image elements can't do. Recommendation: decide before the start, it changes the loading part.
